import { useEffect, useMemo, useRef, useState } from "react";
import {
  clearTab,
  compileKeyframe,
  compilePrompt,
  createLookBundle,
  createPalettePreset,
  defaultLibrary,
  indexLibrary,
  intensityBand,
  keyframeRole,
  normalizeSelection,
  searchPresets,
  selectionCount,
  setPreset,
  switchBundle,
  supportsOutput,
  togglePreset,
  validatePalette,
  VIDEO_ONLY_NOTE,
  type Bundle,
  type CompileResult,
  type Intensities,
  type Library,
  type Preset,
  type Section,
  type Selection,
  type UserReferenceRole,
} from "./library";
import { PresetPanel, SectionIcon, type PanelActions } from "./ui/PresetPanel";
import { MODES, STEP_SHORT, STEP_TITLE, type Mode } from "./ui/mode";
import { isRecord, isString, useStoredState } from "./ui/storage";

/** Merge user-made palettes and looks into the bundled library. */
function withCustom(base: Library, palettes: Preset[], looks: Bundle[]): Library {
  const lib = structuredClone(base);
  for (const s of lib.sections)
    for (const g of s.groups)
      for (const t of g.tabs) if (t.id === "colorGrade") t.presets.push(...palettes);
  lib.bundles.push(...looks);
  return lib;
}

// Guards for values read back from browser storage (see useStoredState).
const isMode = (v: unknown): v is Mode => MODES.some((m) => m.id === v);
const isSelection = (v: unknown): v is Selection =>
  isRecord(v) && Object.values(v).every((ids) => Array.isArray(ids) && ids.every(isString));
const isIntensities = (v: unknown): v is Intensities => isRecord(v) && Object.values(v).every((n) => typeof n === "number");
const isPresetList = (v: unknown): v is Preset[] =>
  Array.isArray(v) && v.every((p) => isRecord(p) && isString(p.id) && isString(p.label) && isString(p.phrase));
const REF_ROLES: UserReferenceRole[] = ["character", "location", "prop"];
const REF_LABELS: Record<UserReferenceRole, string> = { character: "Character image", location: "Location image", prop: "Prop image" };
const isRefList = (v: unknown): v is UserReferenceRole[] =>
  Array.isArray(v) && v.every((r) => REF_ROLES.some((role) => role === r));
const isBundleList = (v: unknown): v is Bundle[] =>
  Array.isArray(v) && v.every((b) => isRecord(b) && isString(b.id) && isString(b.label) && isSelection(b.selection));

interface Step {
  key: string;
  title: string;
  hint: string;
  result: CompileResult;
}

export default function App() {
  const [prompt, setPrompt] = useStoredState("pl:prompt", "A lone dancer on a rain-soaked rooftop at dusk", isString);
  const [motionPrompt, setMotionPrompt] = useStoredState("pl:motionPrompt", "", isString);
  const [mode, setMode] = useStoredState<Mode>("pl:mode", "video", isMode);
  const [rawSelection, setSelection] = useStoredState<Selection>("pl:selection", {}, isSelection);
  const [intensities, setIntensities] = useStoredState<Intensities>("pl:intensities", {}, isIntensities);
  const [palettes, setPalettes] = useStoredState<Preset[]>("pl:palettes", [], isPresetList);
  const [looks, setLooks] = useStoredState<Bundle[]>("pl:looks", [], isBundleList);
  /** Images the user will attach; kept in REF_ROLES order so @Image numbers stay stable. */
  const [userReferences, setUserReferences] = useStoredState<UserReferenceRole[]>("pl:refs", [], isRefList);
  const [open, setOpen] = useState<Section["id"] | null>(null);
  /** Tab the open panel should show; `n` makes a repeat click on the same chip count as a new request. */
  const [focus, setFocus] = useState<{ tabId: string; n: number } | null>(null);
  /** Snapshot taken before a bulk clear, so one click brings it back. */
  const [undo, setUndo] = useState<{ selection: Selection; intensities: Intensities; label: string } | null>(null);

  // Close the open panel on Escape or a click on the empty stage. The inspector stays usable while it is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const onPointer = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el && !el.closest(".composer-wrap, .inspector")) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const index = useMemo(() => indexLibrary(withCustom(defaultLibrary, palettes, looks)), [palettes, looks]);
  const selection = useMemo(() => normalizeSelection(index, rawSelection), [index, rawSelection]);

  const steps: Step[] = useMemo(() => {
    if (mode === "keyframe") {
      const kf = compileKeyframe(index, { prompt, motionPrompt, selection, intensities, userReferences });
      return [
        { key: "still", title: "Step 1 · Keyframe still", hint: "Send to your image model.", result: kf.still },
        { key: "motion", title: "Step 2 · Motion", hint: "Send to your video model with the step 1 image as the start frame.", result: kf.motion },
      ];
    }
    const result = compilePrompt(index, { prompt, selection, intensities, output: mode, userReferences });
    return [{ key: mode, title: mode === "image" ? "Image prompt" : "Video prompt", hint: "", result }];
  }, [index, mode, prompt, motionPrompt, selection, intensities, userReferences]);

  // A removed move forgets its strength, so picking it again starts at the default.
  useEffect(() => {
    const live = new Set(Object.values(selection).flat());
    setIntensities((m) => (Object.keys(m).every((id) => live.has(id)) ? m : Object.fromEntries(Object.entries(m).filter(([id]) => live.has(id)))));
  }, [selection, setIntensities]);

  const gradeNames = index.tabs.get("colorGrade")?.presets.map((p) => p.label) ?? [];

  /** An ordinary pick. It also drops the undo offer, which only makes sense right after a clear. */
  const change = (fn: (s: Selection) => Selection) => {
    setUndo(null);
    setSelection(fn);
  };
  /** A bulk clear of `tabIds` (all tabs when omitted), with a one-click undo. */
  const wipe = (what: string, tabIds?: string[]) => {
    const count = selectionCount(selection, tabIds);
    if (!count) return;
    setUndo({ selection: rawSelection, intensities, label: `Cleared ${count} ${what}preset${count === 1 ? "" : "s"}.` });
    setSelection((s) => (tabIds ? tabIds.reduce(clearTab, s) : {}));
  };
  const restore = () => {
    if (!undo) return;
    setSelection(undo.selection);
    setIntensities(undo.intensities);
    setUndo(null);
  };

  const actions: PanelActions = {
    toggle: (tab, id) => change((s) => togglePreset(normalizeSelection(index, s), tab, id)),
    set: (tabId, id) => change((s) => setPreset(s, tabId, id)),
    setIntensity: (id, v) => setIntensities((m) => ({ ...m, [id]: v })),
    resetTabs: (tabIds, what) => wipe(what, tabIds),
    applyBundle: (b) => change((s) => switchBundle(index, normalizeSelection(index, s), b)),
    saveLook: (name) => {
      try {
        // Built here, not inside the updater: a throw during React's deferred update would escape this catch.
        const look = createLookBundle(name, selection, undefined, index.library.bundles.map((b) => b.label));
        setLooks((l) => [...l, look]);
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : "Could not save the look";
      }
    },
    deleteLook: (id) => setLooks((l) => l.filter((b) => b.id !== id)),
    savePalette: (name, colors) => {
      const errors = validatePalette(name, colors, gradeNames);
      if (!errors.length) {
        const preset = createPalettePreset(name, colors);
        setPalettes((p) => [...p, preset]);
        change((s) => setPreset(s, "colorGrade", preset.id));
      }
      return errors;
    },
    deletePalette: (id) => {
      setPalettes((p) => p.filter((x) => x.id !== id));
      change((s) => (s.colorGrade?.includes(id) ? clearTab(s, "colorGrade") : s));
    },
  };

  const sectionCount = (s: Section) => s.groups.flatMap((g) => g.tabs).reduce((n, t) => n + (selection[t.id]?.length ?? 0), 0);
  const openSection = index.library.sections.find((s) => s.id === open);
  const toggleRef = (role: UserReferenceRole) =>
    setUserReferences((refs) => REF_ROLES.filter((r) => (r === role ? !refs.includes(r) : refs.includes(r))));
  const payload = { mode, prompt, ...(userReferences.length ? { userReferences } : {}), ...(mode === "keyframe" && motionPrompt.trim() ? { motionPrompt } : {}), selection, intensities };
  // "@word" left in the text was never turned into a preset; it would reach the model as-is.
  const typed = mode === "keyframe" ? `${prompt} ${motionPrompt}` : prompt;
  const notes = [...new Set([...typed.matchAll(/(?:^|\s)(@[\w/.-]+)/g)].map((m) => m[1]))].map(
    (word) => `“${word}” is not a preset, so it will be sent to the model as plain text. Pick a suggestion or delete it.`,
  );
  if (!prompt.trim() && selectionCount(selection) > 0) notes.push("No description yet. The prompt is only presets, so the model has no subject.");

  return (
    <div className="app">
      <main className="stage">
        <header className="hero">
          <h1>Preset Library</h1>
          <p>Camera, scene and colour presets that compile into a structured prompt for video, stills, or a keyframe that becomes a video. Prototype for Creative AI Studio.</p>
        </header>

        <div className="composer-wrap">
          {openSection && (
            <PresetPanel
              key={openSection.id}
              section={openSection}
              index={index}
              selection={selection}
              intensities={intensities}
              mode={mode}
              actions={actions}
              focus={focus}
              onClose={() => setOpen(null)}
            />
          )}

          <div className="composer">
            <div className="mode-row">
              <div className="seg mode-seg" role="radiogroup" aria-label="Output">
                {MODES.map((m) => (
                  <button key={m.id} role="radio" aria-checked={mode === m.id} className={mode === m.id ? "on" : ""} title={m.hint} onClick={() => setMode(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
              <span className="muted small">{MODES.find((m) => m.id === mode)?.hint}</span>
            </div>

            <div className="preset-buttons">
              {index.library.sections.map((s) => (
                <button key={s.id} className={`preset-btn ${open === s.id ? "on" : ""}`} onClick={() => { setFocus(null); setOpen(open === s.id ? null : s.id); }}>
                  <SectionIcon id={s.id} />
                  <span>{s.label}</span>
                  {sectionCount(s) > 0 && <span className="badge">{sectionCount(s)}</span>}
                </button>
              ))}
            </div>

            <Chips
              index={index}
              selection={selection}
              intensities={intensities}
              mode={mode}
              onRemove={(tabId, id) => change((s) => { const tab = index.tabs.get(tabId); return tab ? togglePreset(s, tab, id) : s; })}
              onOpen={(sectionId, tabId) => { setOpen(sectionId); setFocus((f) => ({ tabId, n: (f?.n ?? 0) + 1 })); }}
              onClearAll={() => wipe("")}
            />
            {undo && (
              <p className="undo" role="status">
                {undo.label} <button className="link" onClick={restore}>Undo</button>
              </p>
            )}

            <div className="ref-row" role="group" aria-label="Attached images">
              <span className="muted small">Attaching</span>
              {REF_ROLES.map((role) => (
                <button key={role} className={`preset-btn small ${userReferences.includes(role) ? "on" : ""}`} aria-pressed={userReferences.includes(role)} onClick={() => toggleRef(role)}>
                  {REF_LABELS[role]}
                </button>
              ))}
            </div>

            <PromptInput
              value={prompt}
              onChange={setPrompt}
              index={index}
              mode={mode}
              placeholder={
                userReferences.length
                  ? "Describe only the action. The attached images already show who and where. Type @ to add a preset"
                  : mode === "keyframe"
                  ? "Describe the first frame: subject, setting, the moment. Type @ to add a preset"
                  : "Describe the shot. Type @ to add a preset, e.g. @85mm or @neon"
              }
              onPick={(tabId, id) => change((s) => { const tab = index.tabs.get(tabId); return !tab || s[tabId]?.includes(id) ? s : togglePreset(s, tab, id); })}
            />
            {mode === "keyframe" && (
              <label className="motion-field">
                <span>Motion <em className="muted">optional</em></span>
                <textarea
                  rows={1}
                  value={motionPrompt}
                  placeholder="What happens once the clip starts, e.g. “she turns and walks toward the door”. Empty = reuse the description above."
                  onChange={(e) => setMotionPrompt(e.target.value)}
                />
              </label>
            )}
          </div>
        </div>
      </main>

      <Inspector steps={steps} payload={payload} index={index} notes={notes} />
    </div>
  );
}

// ------------------------------------------------------------------ chips

function Chips({
  index,
  selection,
  intensities,
  mode,
  onRemove,
  onOpen,
  onClearAll,
}: {
  index: ReturnType<typeof indexLibrary>;
  selection: Selection;
  intensities: Intensities;
  mode: Mode;
  onRemove: (tabId: string, id: string) => void;
  onOpen: (section: Section["id"], tabId: string) => void;
  onClearAll: () => void;
}) {
  const sectionOf = (tabId: string) =>
    index.library.sections.find((s) => s.groups.some((g) => g.tabs.some((t) => t.id === tabId)))!.id;
  const chips = index.library.compileOrder.flatMap((tabId) => (selection[tabId] ?? []).map((id) => ({ tabId, id })));
  if (!chips.length) return null;
  return (
    <div className="chips">
      {chips.map(({ tabId, id }) => {
        const ref = index.byPresetId.get(id);
        if (!ref) return null;
        const sec = sectionOf(tabId);
        const band = ref.tab.kind === "movement" ? intensityBand(index.library.intensityBands, intensities[id] ?? 50).label : null;
        const off = mode === "image" && !supportsOutput(ref.tab, ref.preset, "image");
        const role = mode === "keyframe" ? keyframeRole(ref.tab, ref.preset) : null;
        const phrase = mode === "image" ? (ref.preset.stillPhrase ?? ref.preset.phrase) : ref.preset.phrase;
        return (
          <span key={`${tabId}:${id}`} className={`chip chip-${sec} ${off ? "off" : ""}`}>
            <button className="chip-main" onClick={() => onOpen(sec, tabId)} title={off ? "Video only: not used for the image" : phrase}>
              {role && <span className="step" title={STEP_TITLE[role]}>{STEP_SHORT[role]}</span>}
              <em>{ref.tab.label}</em> {ref.preset.label}
              {band && band !== "Moderate" && !off && <small> · {band}</small>}
              {off && <small> · video only</small>}
            </button>
            <button className="chip-x" onClick={() => onRemove(tabId, id)} aria-label={`Remove ${ref.preset.label}`}>✕</button>
          </span>
        );
      })}
      <button className="link small" onClick={onClearAll}>Clear all</button>
    </div>
  );
}

// ------------------------------------------------------------------ prompt with @-mentions

function PromptInput({
  value,
  onChange,
  index,
  mode,
  placeholder,
  onPick,
}: {
  value: string;
  onChange: (v: string) => void;
  index: ReturnType<typeof indexLibrary>;
  mode: Mode;
  placeholder: string;
  onPick: (tabId: string, id: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const results = mention?.query ? searchPresets(index, mention.query, 8, mode === "image" ? "image" : undefined) : [];

  const update = (text: string, caret: number) => {
    onChange(text);
    const m = /@([\w/.-]*)$/.exec(text.slice(0, caret));
    setMention(m ? { start: caret - m[0].length, query: m[1] } : null);
    setActive(0);
  };

  const pick = (i: number) => {
    const r = results[i];
    if (!r || !mention || !ref.current) return;
    const caret = ref.current.selectionStart;
    const next = (value.slice(0, mention.start) + value.slice(caret)).replace(/ {2,}/g, " ");
    onChange(next);
    onPick(r.tab.id, r.preset.id);
    setMention(null);
  };

  return (
    <div className="prompt">
      <textarea
        ref={ref}
        rows={2}
        value={value}
        placeholder={placeholder}
        onChange={(e) => update(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          if (!results.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % results.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + results.length) % results.length); }
          else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(active); }
          else if (e.key === "Escape") { e.stopPropagation(); setMention(null); }
        }}
        onBlur={() => setTimeout(() => setMention(null), 120)}
      />
      {mention?.query && results.length === 0 && <p className="mentions none">No preset matches “@{mention.query}”.</p>}
      {results.length > 0 && (
        <ul className="mentions" role="listbox">
          {results.map((r, i) => (
            <li key={r.preset.id} role="option" aria-selected={i === active} className={i === active ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); pick(i); }}>
              <strong>{r.preset.label}</strong>
              <span>{r.tab.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ inspector

function Inspector({
  steps,
  payload,
  index,
  notes,
}: {
  /** Problems with what was typed, shown with the compile warnings. */
  notes: string[];
  steps: Step[];
  payload: { mode: Mode; prompt: string; motionPrompt?: string; userReferences?: UserReferenceRole[]; selection: Selection; intensities: Intensities };
  index: ReturnType<typeof indexLibrary>;
}) {
  const [view, setView] = useState<"prompt" | "parts" | "json">("prompt");
  const [copied, setCopied] = useState<string | null>(null);
  /** The text whose copy failed; the message goes away as soon as that text changes. */
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("Clipboard unavailable")))
      .then(() => {
        setCopyFailed(null);
        setCopied(key);
        setTimeout(() => setCopied(null), 1200);
      })
      .catch(() => setCopyFailed(text));
  };
  const json = JSON.stringify(
    {
      ...payload,
      intensities: Object.fromEntries(Object.entries(payload.intensities).filter(([id]) => Object.values(payload.selection).flat().includes(id))),
    },
    null,
    2,
  );
  const multi = steps.length > 1;
  const presetCount = new Set(steps.flatMap((s) => s.result.parts.map((p) => p.presetId))).size;
  const words = steps.reduce((n, s) => n + s.result.text.split(/\s+/).filter(Boolean).length, 0);
  const all = [...new Set([...notes, ...steps.flatMap((s) => s.result.warnings)])];
  // Leaving moves out of an image is expected: one quiet line, not an alarm per preset.
  const skipped = all.filter((w) => w.includes(VIDEO_ONLY_NOTE)).length;
  const warnings = all.filter((w) => !w.includes(VIDEO_ONLY_NOTE));
  const copyText = view === "json" ? json : steps.map((s) => (multi ? `${s.title}\n${s.result.text}` : s.result.text)).join("\n\n");
  const copyBroken = copyFailed !== null && (copyFailed === copyText || steps.some((s) => s.result.text === copyFailed));

  return (
    <aside className="inspector">
      <div className="inspector-head">
        <h2>Compiled prompt{multi ? "s" : ""}</h2>
        <span className="muted">{presetCount} presets · {words} words</span>
      </div>
      <div className="seg">
        {(["prompt", "parts", "json"] as const).map((v) => (
          <button key={v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
            {v === "prompt" ? "Prompt" : v === "parts" ? "Breakdown" : "Payload"}
          </button>
        ))}
      </div>

      {view !== "json" &&
        steps.map(({ key, title, hint, result }) => (
          <section key={key} className={`step-block ${multi ? "boxed" : ""}`}>
            {multi && (
              <header className="step-head">
                <div>
                  <h3>{title}</h3>
                  <p className="muted small">{hint}</p>
                </div>
                <button className="btn small ghost" onClick={() => copy(key, result.text)}>{copied === key ? "Copied" : "Copy"}</button>
              </header>
            )}

            {view === "prompt" && <p className="compiled">{result.text || <span className="muted">Write a prompt or pick presets.</span>}</p>}

            {view === "parts" && (
              <ol className="parts">
                {result.parts.map((p) => (
                  <li key={p.presetId}>
                    <div className="part-head">
                      <span className="tag">{index.tabs.get(p.tabId)?.label}</span>
                      <strong>{p.label}</strong>
                      {p.source === "inline" && <span className="tag">inline</span>}
                    </div>
                    <p>{p.text}</p>
                  </li>
                ))}
                {!result.parts.length && <p className="muted">No presets in this step.</p>}
              </ol>
            )}

            {result.references.length > 0 && (
              <div className="refs">
                <h3>Image references</h3>
                {result.references.map((r) => (
                  <p key={r.presetId ?? r.role} className="muted">
                    {r.slot
                      ? `${r.label}: attach your ${r.role} image as image ${r.slot}.`
                      : r.role === "start-frame"
                      ? "Start frame: attach the image generated in step 1."
                      : `${r.label}: send the preview frame with the prompt${r.image ? "" : " (no preview media yet)"}`}
                  </p>
                ))}
              </div>
            )}
          </section>
        ))}

      {view === "json" && <pre className="json">{json}</pre>}

      {skipped > 0 && <p className="muted small">{skipped} video-only preset{skipped === 1 ? " is" : "s are"} left out of the image prompt.</p>}
      {warnings.map((w) => <p key={w} className="notice">{w}</p>)}
      {copyBroken && <p className="error" role="alert">Couldn't copy to the clipboard. Select the text above and copy it manually.</p>}

      <button
        className="btn wide"
        onClick={() =>
          copy("all", copyText)
        }
      >
        {copied === "all" ? "Copied" : view === "json" ? "Copy payload" : multi ? "Copy both prompts" : "Copy prompt"}
      </button>
    </aside>
  );
}
