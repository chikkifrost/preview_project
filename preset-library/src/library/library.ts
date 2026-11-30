import type { Bundle, IntensityBand, KeyframeRole, Library, OutputKind, Preset, Selection, Tab } from "./types";

export interface PresetRef {
  tab: Tab;
  preset: Preset;
}

/** Fast lookups over a library. Build once per library version. */
export interface LibraryIndex {
  library: Library;
  tabs: Map<string, Tab>;
  /** tabId → presetId → preset */
  presets: Map<string, Map<string, Preset>>;
  /** presetId → owning tab + preset (preset ids are unique library-wide) */
  byPresetId: Map<string, PresetRef>;
  bundles: Map<string, Bundle>;
}

export function indexLibrary(library: Library): LibraryIndex {
  const tabs = new Map<string, Tab>();
  const presets = new Map<string, Map<string, Preset>>();
  const byPresetId = new Map<string, PresetRef>();
  for (const section of library.sections)
    for (const group of section.groups)
      for (const tab of group.tabs) {
        tabs.set(tab.id, tab);
        presets.set(tab.id, new Map(tab.presets.map((p) => [p.id, p])));
        for (const preset of tab.presets) byPresetId.set(preset.id, { tab, preset });
      }
  return { library, tabs, presets, byPresetId, bundles: new Map(library.bundles.map((b) => [b.id, b])) };
}

/** Structural checks. Returns a list of problems; empty means valid. */
export function validateLibrary(library: Library): string[] {
  const errors: string[] = [];
  const tabIds = new Set<string>();
  const presetIds = new Set<string>();
  const hex = /^#[0-9a-fA-F]{6}$/;
  for (const section of library.sections)
    for (const group of section.groups)
      for (const tab of group.tabs) {
        if (tabIds.has(tab.id)) errors.push(`duplicate tab id "${tab.id}"`);
        tabIds.add(tab.id);
        for (const p of tab.presets) {
          if (presetIds.has(p.id)) errors.push(`duplicate preset id "${p.id}"`);
          presetIds.add(p.id);
          if (!/^[a-z0-9_]{1,64}$/.test(p.id)) errors.push(`invalid preset id "${p.id}"`);
          if (!p.phrase.trim()) errors.push(`preset "${p.id}" has an empty phrase`);
          for (const s of p.swatches ?? []) if (!hex.test(s)) errors.push(`preset "${p.id}" has bad swatch ${s}`);
          if (p.outputs) {
            if (!validOutputs(p.outputs)) errors.push(`preset "${p.id}" has invalid outputs`);
            else if (p.outputs.some((o) => !tabOutputs(tab).includes(o)))
              errors.push(`preset "${p.id}" lists an output its tab "${tab.id}" does not support`);
          }
          if (p.stillPhrase !== undefined && (!p.stillPhrase.trim() || !outputsFor(tab, p).includes("image")))
            errors.push(`preset "${p.id}" has a stillPhrase but cannot be used for images`);
        }
        if (tab.outputs && !validOutputs(tab.outputs)) errors.push(`tab "${tab.id}" has invalid outputs`);
        if (tab.keyframe && !["still", "motion", "both"].includes(tab.keyframe))
          errors.push(`tab "${tab.id}" has invalid keyframe role "${tab.keyframe}"`);
        if (tab.keyframe && tab.keyframe !== "motion" && !tabOutputs(tab).includes("image"))
          errors.push(`tab "${tab.id}" is video-only, so its keyframe role must be "motion"`);
      }
  for (const id of library.compileOrder) if (!tabIds.has(id)) errors.push(`compileOrder names unknown tab "${id}"`);
  for (const id of tabIds) if (!library.compileOrder.includes(id)) errors.push(`tab "${id}" missing from compileOrder`);
  for (const pair of library.conflicts ?? [])
    for (const id of pair) if (!tabIds.has(id) && !presetIds.has(id)) errors.push(`conflict names unknown preset or tab "${id}"`);
  const bands = library.intensityBands;
  if (!bands.length || bands[bands.length - 1].max !== 100) errors.push("intensity bands must end at 100");
  for (let i = 1; i < bands.length; i++)
    if (bands[i].max <= bands[i - 1].max) errors.push("intensity bands must be ascending");
  for (const b of library.bundles)
    for (const [tabId, ids] of Object.entries(b.selection))
      for (const id of ids)
        if (!tabIds.has(tabId) || !presetIds.has(id)) errors.push(`bundle "${b.id}" references unknown ${tabId}/${id}`);
  return errors;
}

function validOutputs(o: unknown): boolean {
  return Array.isArray(o) && o.length > 0 && o.every((x) => x === "video" || x === "image");
}

// ---------------------------------------------------------------- outputs (video / image / keyframe)

const ALL_OUTPUTS: OutputKind[] = ["video", "image"];

function tabOutputs(tab: Tab): OutputKind[] {
  return tab.outputs ?? ALL_OUTPUTS;
}

/** Outputs a preset applies to: its own list, else its tab's, else both. */
export function outputsFor(tab: Tab, preset?: Preset): OutputKind[] {
  return preset?.outputs ?? tabOutputs(tab);
}

export function supportsOutput(tab: Tab, preset: Preset | undefined, output: OutputKind): boolean {
  return outputsFor(tab, preset).includes(output);
}

/** True when every preset in the tab is video-only (the whole tab is meaningless for stills). */
export function isVideoOnlyTab(tab: Tab): boolean {
  return !tabOutputs(tab).includes("image");
}

/** Which keyframe step(s) a preset feeds. Video-only presets always go to the motion step. */
export function keyframeRole(tab: Tab, preset?: Preset): KeyframeRole {
  if (!supportsOutput(tab, preset, "image")) return "motion";
  return tab.keyframe ?? "still";
}

// ---------------------------------------------------------------- selection

/** Select or deselect a preset, honouring the tab's single/multi rule. */
export function togglePreset(selection: Selection, tab: Tab, presetId: string): Selection {
  const current = selection[tab.id] ?? [];
  let next: string[];
  if (current.includes(presetId)) next = current.filter((id) => id !== presetId);
  else next = tab.selection === "single" ? [presetId] : [...current, presetId];
  return withTab(selection, tab.id, next);
}

/** Force a single value (used by sliders). `null` clears the tab ("Auto"). */
export function setPreset(selection: Selection, tabId: string, presetId: string | null): Selection {
  return withTab(selection, tabId, presetId ? [presetId] : []);
}

export function clearTab(selection: Selection, tabId: string): Selection {
  return withTab(selection, tabId, []);
}

function withTab(selection: Selection, tabId: string, ids: string[]): Selection {
  const next = { ...selection };
  if (ids.length) next[tabId] = ids;
  else delete next[tabId];
  return next;
}

/**
 * Drop unknown tabs/presets, dedupe, and keep only the last value on
 * single-select tabs. Use on anything loaded from storage or the network.
 */
export function normalizeSelection(index: LibraryIndex, selection: Selection): Selection {
  const out: Selection = {};
  for (const [tabId, ids] of Object.entries(selection)) {
    const tab = index.tabs.get(tabId);
    const known = index.presets.get(tabId);
    if (!tab || !known) continue;
    const valid = [...new Set(ids)].filter((id) => known.has(id));
    const kept = tab.selection === "single" ? valid.slice(-1) : valid;
    if (kept.length) out[tabId] = kept;
  }
  return out;
}

/** Apply a saved look. "merge" layers it on top; "replace" starts fresh. */
export function applyBundle(
  index: LibraryIndex,
  selection: Selection,
  bundle: Bundle,
  mode: "merge" | "replace" = "merge",
): Selection {
  const base: Selection = mode === "replace" ? {} : { ...selection };
  for (const [tabId, ids] of Object.entries(bundle.selection)) {
    const tab = index.tabs.get(tabId);
    if (!tab) continue;
    base[tabId] = tab.selection === "single" ? ids.slice(-1) : [...new Set([...(base[tabId] ?? []), ...ids])];
  }
  return normalizeSelection(index, base);
}

/** True when every preset of the look is currently selected. */
export function isBundleApplied(selection: Selection, bundle: Bundle): boolean {
  const entries = Object.entries(bundle.selection);
  return entries.length > 0 && entries.every(([tabId, ids]) => ids.every((id) => selection[tabId]?.includes(id)));
}

/** Take a look's presets back out, leaving every other pick as it was. */
export function removeBundle(selection: Selection, bundle: Bundle): Selection {
  return Object.entries(bundle.selection).reduce(
    (s, [tabId, ids]) => withTab(s, tabId, (s[tabId] ?? []).filter((id) => !ids.includes(id))),
    selection,
  );
}

/**
 * Switch to a look: looks already applied are taken out first, so two looks never blend.
 * Choosing the applied look again removes it.
 */
export function switchBundle(index: LibraryIndex, selection: Selection, bundle: Bundle): Selection {
  if (isBundleApplied(selection, bundle)) return removeBundle(selection, bundle);
  const cleared = index.library.bundles.filter((b) => b.id !== bundle.id && isBundleApplied(selection, b)).reduce(removeBundle, selection);
  return applyBundle(index, cleared, bundle, "merge");
}

export function selectionCount(selection: Selection, tabIds?: Iterable<string>): number {
  const ids = tabIds ? [...tabIds] : Object.keys(selection);
  return ids.reduce((n, id) => n + (selection[id]?.length ?? 0), 0);
}

// ---------------------------------------------------------------- intensity

export const DEFAULT_INTENSITY = 50;

export function clampIntensity(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(Math.max(value, 0), 100)) : DEFAULT_INTENSITY;
}

export function intensityBand(bands: IntensityBand[], value: number): IntensityBand {
  const v = clampIntensity(value);
  return bands.find((b) => v <= b.max) ?? bands[bands.length - 1];
}

// ---------------------------------------------------------------- search

/** Scored search over labels, tab names, tags and phrases. Pass `output` to hide presets that don't apply. */
export function searchPresets(index: LibraryIndex, query: string, limit = 20, output?: OutputKind): PresetRef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: { ref: PresetRef; score: number }[] = [];
  for (const ref of index.byPresetId.values()) {
    if (output && !supportsOutput(ref.tab, ref.preset, output)) continue;
    const label = ref.preset.label.toLowerCase();
    const tabLabel = ref.tab.label.toLowerCase();
    let score = 0;
    if (label === q) score = 100;
    else if (label.startsWith(q)) score = 80;
    else if (label.includes(q)) score = 60;
    else if (tabLabel.includes(q)) score = 40;
    else if (ref.preset.tags?.some((t) => t.toLowerCase().includes(q))) score = 30;
    else if (ref.preset.phrase.toLowerCase().includes(q)) score = 10;
    if (score) scored.push({ ref, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.ref.preset.label.localeCompare(b.ref.preset.label))
    .slice(0, limit)
    .map((s) => s.ref);
}
