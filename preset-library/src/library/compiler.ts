import { DEFAULT_INTENSITY, clampIntensity, intensityBand, keyframeRole, supportsOutput, type LibraryIndex } from "./library";
import type { Intensities, OutputKind, Preset, Selection, Tab } from "./types";

/**
 * Prompt tokens.
 *
 * Presets can live inline in the prompt text as tokens so the user (or a saved
 * prompt) keeps a stable reference while the phrase wording evolves server-side:
 *   [[p:tabId:presetId]]               a preset
 *   [[m:presetId]] / [[m:presetId:75]] a camera move with optional intensity 0–100
 */
const PRESET_TOKEN = /\[\[p:([A-Za-z0-9_]+):([a-z0-9_]+)\]\]/g;
const MOVE_TOKEN = /\[\[m:([a-z0-9_]+)(?::(\d{1,3}))?\]\]/g;

export function presetToken(tabId: string, presetId: string): string {
  return `[[p:${tabId}:${presetId}]]`;
}

export function moveToken(presetId: string, intensity?: number): string {
  return intensity === undefined ? `[[m:${presetId}]]` : `[[m:${presetId}:${clampIntensity(intensity)}]]`;
}

export interface ParsedToken {
  kind: "preset" | "move";
  tabId?: string;
  presetId: string;
  intensity?: number;
  token: string;
}

export function parseTokens(text: string): ParsedToken[] {
  const out: (ParsedToken & { at: number })[] = [];
  for (const m of text.matchAll(PRESET_TOKEN))
    out.push({ kind: "preset", tabId: m[1], presetId: m[2], token: m[0], at: m.index ?? 0 });
  for (const m of text.matchAll(MOVE_TOKEN))
    out.push({
      kind: "move",
      presetId: m[1],
      intensity: m[2] === undefined ? undefined : clampIntensity(Number(m[2])),
      token: m[0],
      at: m.index ?? 0,
    });
  return out.sort((a, b) => a.at - b.at).map(({ at: _at, ...t }) => t);
}

export function stripTokens(text: string): string {
  return tidy(text.replace(PRESET_TOKEN, "").replace(MOVE_TOKEN, ""));
}

// ---------------------------------------------------------------- phrases

/**
 * Full prompt text for one preset, including intensity + constraint for moves.
 * For images, `stillPhrase` replaces `phrase` when the preset has one.
 */
export function phraseFor(index: LibraryIndex, tab: Tab, preset: Preset, intensity?: number, output: OutputKind = "video"): string {
  if (tab.kind !== "movement") return ensureSentence(output === "image" ? (preset.stillPhrase ?? preset.phrase) : preset.phrase);
  const band = intensityBand(index.library.intensityBands, intensity ?? DEFAULT_INTENSITY);
  let text = `Camera movement: ${trimEnd(preset.phrase)}`;
  if (band.phrase) text += `, ${band.phrase}`;
  text += ".";
  if (preset.constraint) text += ` (${capitalise(trimEnd(preset.constraint))}.)`;
  return text;
}

// ---------------------------------------------------------------- compile

export interface CompiledPart {
  tabId: string;
  presetId: string;
  label: string;
  text: string;
  source: "selection" | "inline";
}

/** An image the user attaches to say who or where; the prompt then names it instead of describing it. */
export type UserReferenceRole = "character" | "location" | "prop";

/** Opening line per user reference, tested on Nano Banana Pro via Higgsfield (Nov 2026). `@Image N` = attach order. */
export const REFERENCE_LINES: Record<UserReferenceRole, (tag: string) => string> = {
  character: (tag) => `${tag} is the character: keep their face, hair and outfit exactly.`,
  location: (tag) => `${tag} is the location: use it only to know what the place looks like; set the camera as described below.`,
  // Not yet tested on Nano Banana Pro, unlike the two lines above.
  prop: (tag) => `${tag} is the prop: keep its shape, colour and details exactly.`,
};

export interface ModelReference {
  /**
   * character / location / prop: an image the user attaches, named in the prompt as `@Image N` (N = `slot`).
   * style-reference: a preset's preview frame, sent to steer the look (colour grades).
   * start-frame: the image the video must begin on (keyframe step 2: the step-1 still).
   */
  role: UserReferenceRole | "style-reference" | "start-frame";
  /** 1-based attach position for user references; the prompt calls it `@Image <slot>`. */
  slot?: number;
  label: string;
  tabId?: string;
  presetId?: string;
  /** Image to attach. Undefined until real media exists, or (start-frame) until step 1 has run. */
  image?: string;
}

export interface CompileResult {
  /** What this prompt is for. */
  output: OutputKind;
  /** Final prompt to send to the generation model. */
  text: string;
  parts: CompiledPart[];
  references: ModelReference[];
  warnings: string[];
}

export interface CompileInput {
  prompt: string;
  selection: Selection;
  intensities?: Intensities;
  /** Target model id; presets restricted to other models are skipped. */
  model?: string;
  /**
   * "video" (default) or "image". For images, video-only presets (camera moves,
   * timing, pacing, edit structure) are skipped with a warning and `stillPhrase` is used.
   */
  output?: OutputKind;
  /**
   * Images the user will attach, in attach order. Each gets a line naming its role before the prompt,
   * so the prompt itself only needs the action (don't re-describe what an image already shows).
   */
  userReferences?: UserReferenceRole[];
}

/**
 * Turn the user's prompt + selected presets into the final model prompt.
 *
 * Structure: reference lines, then the user's action/scene text, then one sentence per preset.
 * 1. Inline tokens in the prompt are expanded in place.
 * 2. Panel selections are appended in the library's `compileOrder`
 *    (scene → frame → motion → light → colour), skipping anything already
 *    expanded inline so nothing is said twice.
 */
/** Marks the warning for a preset left out of an image prompt. Expected, so a UI may show it quietly. */
export const VIDEO_ONLY_NOTE = "only applies to video";

export function compilePrompt(index: LibraryIndex, input: CompileInput): CompileResult {
  const output = input.output ?? "video";
  return compileCore(index, input, {
    output,
    include: (tab, preset) =>
      supportsOutput(tab, preset, output) || `"${preset.label}" ${VIDEO_ONLY_NOTE}; skipped for the image.`,
  });
}

// ---------------------------------------------------------------- keyframe → video

export interface KeyframeInput {
  /** The shot: subject, setting, the moment. Used for the still, and for the motion step unless `motionPrompt` is set. */
  prompt: string;
  /** Optional: what happens once the clip starts ("she turns and walks to the door"). */
  motionPrompt?: string;
  selection: Selection;
  intensities?: Intensities;
  /** Images attached to step 1 (the still); step 2 inherits them through the start frame. */
  userReferences?: UserReferenceRole[];
  /** Image model for step 1. */
  imageModel?: string;
  /** Video model for step 2. */
  videoModel?: string;
}

export interface KeyframeResult {
  /** Step 1: generate this still with an image model. */
  still: CompileResult;
  /** Step 2: animate the step-1 still (attached as the `start-frame` reference) with a video model. */
  motion: CompileResult;
}

/** Opening line of every step-2 prompt: the start frame already carries the look. */
export const KEYFRAME_MOTION_LEAD =
  "Animate the provided start frame. Keep the subject, setting, lighting and colour exactly as they appear in it; add only the motion described.";

/**
 * Two prompts from one selection: a keyframe still, then the motion that animates it.
 *
 * Look, lens, light and colour go into the still only: once they are in the frame,
 * the video model inherits them. Camera moves, timing, pacing and structure go into
 * the motion prompt only. Tabs with keyframe role "both" (style, performance, blocking)
 * go into each, using `stillPhrase` for the still. A preset is never warned about just
 * because it belongs to the other step.
 */
export function compileKeyframe(index: LibraryIndex, input: KeyframeInput): KeyframeResult {
  const { prompt, selection, intensities } = input;
  const still = compileCore(
    index,
    { prompt, selection, intensities, model: input.imageModel, userReferences: input.userReferences },
    { output: "image", include: (tab, preset) => keyframeRole(tab, preset) !== "motion" },
  );
  const motion = compileCore(
    index,
    { prompt: input.motionPrompt?.trim() || prompt, selection, intensities, model: input.videoModel },
    { output: "video", include: (tab, preset) => keyframeRole(tab, preset) !== "still", lead: KEYFRAME_MOTION_LEAD },
  );
  motion.references.unshift({ role: "start-frame", label: "Keyframe still from step 1" });
  return { still, motion };
}

// ---------------------------------------------------------------- core

interface CoreOptions {
  output: OutputKind;
  /** true = use; false = belongs to another step, drop silently; string = drop with this warning. */
  include: (tab: Tab, preset: Preset) => boolean | string;
  /** Sentence placed before the user's prompt. */
  lead?: string;
}

function compileCore(index: LibraryIndex, input: CompileInput, opts: CoreOptions): CompileResult {
  const { selection, intensities = {}, model } = input;
  const { output } = opts;
  const parts: CompiledPart[] = [];
  const references: ModelReference[] = [];
  const warnings: string[] = [];
  const used = new Set<string>();

  const emit = (tab: Tab, preset: Preset, source: CompiledPart["source"], intensity?: number) => {
    if (used.has(preset.id)) return "";
    used.add(preset.id);
    const ok = opts.include(tab, preset);
    if (ok !== true) {
      if (typeof ok === "string") warnings.push(ok);
      return "";
    }
    if (model && preset.models && !preset.models.includes(model)) {
      warnings.push(`"${preset.label}" is not available for ${model}; skipped.`);
      return "";
    }
    // A second move in the same prompt reads as an addition, not a new instruction.
    const combined = tab.kind === "movement" && parts.some((p) => index.tabs.get(p.tabId)?.kind === "movement");
    const phrase = phraseFor(index, tab, preset, intensity, output);
    const text = combined ? phrase.replace(/^Camera movement: /, "At the same time, ") : phrase;
    parts.push({ tabId: tab.id, presetId: preset.id, label: preset.label, text, source });
    // A user-made palette has no preview frame to send.
    if (tab.modelReference === "preview-frame" && !preset.tags?.includes("custom"))
      references.push({ role: "style-reference", tabId: tab.id, presetId: preset.id, label: preset.label, image: preset.preview?.poster });
    return text;
  };

  // 1. inline tokens
  let body = input.prompt
    .replace(PRESET_TOKEN, (_m, tabId: string, presetId: string) => {
      const tab = index.tabs.get(tabId);
      const preset = index.presets.get(tabId)?.get(presetId);
      if (!tab || !preset) {
        warnings.push(`Unknown preset token ${tabId}/${presetId}; removed.`);
        return "";
      }
      return emit(tab, preset, "inline");
    })
    .replace(MOVE_TOKEN, (_m, presetId: string, value?: string) => {
      const ref = index.byPresetId.get(presetId);
      if (!ref || ref.tab.kind !== "movement") {
        warnings.push(`Unknown camera move ${presetId}; removed.`);
        return "";
      }
      const intensity = value === undefined ? intensities[presetId] : Number(value);
      return emit(ref.tab, ref.preset, "inline", intensity);
    });
  body = tidy(body);

  // 2. panel selections, in compile order
  const appended: string[] = [];
  for (const tabId of index.library.compileOrder) {
    const tab = index.tabs.get(tabId);
    const ids = selection[tabId];
    if (!tab || !ids?.length) continue;
    const valid = ids.filter((id) => index.presets.get(tabId)?.has(id));
    const chosen = tab.selection === "single" ? valid.slice(-1) : valid;
    for (const id of chosen) {
      const text = emit(tab, index.presets.get(tabId)!.get(id)!, "selection", intensities[id]);
      if (text) appended.push(text);
    }
  }

  // 3. presets that made it into this prompt but pull against each other
  const matches = (side: string) => parts.filter((p) => p.presetId === side || p.tabId === side);
  const clashes = new Set<string>();
  for (const [a, b] of index.library.conflicts ?? [])
    for (const x of matches(a))
      for (const y of matches(b))
        if (x.presetId !== y.presetId) clashes.add([x.label, y.label].sort().map((l) => `"${l}"`).join(" and "));
  for (const pair of clashes) warnings.push(`${pair} work against each other; the model will likely follow only one.`);

  const userRefs = (input.userReferences ?? []).map((role, i) => ({ role, slot: i + 1, label: `@Image ${i + 1}` }));
  const refLines = userRefs.map((r) => REFERENCE_LINES[r.role](r.label));
  const text = tidy([opts.lead, ...refLines, body && ensureSentence(body), ...appended].filter(Boolean).join(" "));
  return { output, text, parts, references: [...userRefs, ...references], warnings };
}

// ---------------------------------------------------------------- helpers

function tidy(s: string): string {
  return s.replace(/[ \t]{2,}/g, " ").replace(/\s+([.,;])/g, "$1").trim();
}
function trimEnd(s: string): string {
  return s.trim().replace(/[.;,\s]+$/, "");
}
function ensureSentence(s: string): string {
  const t = s.trim();
  return /[.!?)]$/.test(t) ? t : `${t}.`;
}
function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
