import { useEffect, useMemo, useRef, useState } from "react";
import {
  intensityBand,
  isBundleApplied,
  LOOK_NAME_MAX,
  searchPresets,
  isVideoOnlyTab,
  keyframeRole,
  supportsOutput,
  DEFAULT_INTENSITY,
  validatePalette,
  normalizeHex,
  type Bundle,
  type Group,
  type Intensities,
  type LibraryIndex,
  type Preset,
  type Section,
  type Selection,
  type Tab,
} from "../library";
import { ApertureDiagram, FocalDiagram, focalDegrees, FovOverlay, TileMedia, tileStill } from "./art";
import { STEP_SHORT, STEP_TITLE, type Mode } from "./mode";
import { isString, useStoredState } from "./storage";

const TILE = { min: 130, max: 280 } as const;
const isTileSize = (v: unknown): v is number => typeof v === "number" && v >= TILE.min && v <= TILE.max;
/** Offered by "Add colour" in turn, so a new row never duplicates an existing one. */
const SPARE_COLORS = ["#808080", "#F2E8C9", "#2E5E4E", "#7A3E65", "#D9A441", "#3B6FB5", "#B54B3B", "#5C5C5C", "#A8C0B0", "#2B2B2B", "#E0E0E0", "#6B4E2E"];

export interface PanelActions {
  toggle: (tab: Tab, presetId: string) => void;
  set: (tabId: string, presetId: string | null) => void;
  setIntensity: (presetId: string, value: number) => void;
  /** `what` names the scope in the undo message, with a trailing space ("camera "). */
  resetTabs: (tabIds: string[], what: string) => void;
  applyBundle: (bundle: Bundle) => void;
  saveLook: (name: string) => string | null;
  deleteLook: (id: string) => void;
  savePalette: (name: string, colors: string[]) => string[];
  deletePalette: (id: string) => void;
}

interface Props {
  section: Section;
  index: LibraryIndex;
  selection: Selection;
  intensities: Intensities;
  /** Output mode: dims video-only presets for images, labels keyframe steps. */
  mode: Mode;
  actions: PanelActions;
  /** Tab to bring into view (set when the panel is opened from a chip). */
  focus?: { tabId: string; n: number } | null;
  onClose: () => void;
}

export function PresetPanel({ section, index, selection, intensities, mode, actions, focus, onClose }: Props) {
  const [groupId, setGroupId] = useStoredState(`pl:group:${section.id}`, section.groups[0].id, isString);
  const [query, setQuery] = useState("");
  const [tileSize, setTileSize] = useStoredState("pl:tileSize", 190, isTileSize);
  const group = section.groups.find((g) => g.id === groupId) ?? section.groups[0];
  const sectionTabIds = section.groups.flatMap((g) => g.tabs.map((t) => t.id));

  const results = useMemo(() => {
    if (!query.trim()) return null;
    // Same matcher as the @-mention search, so names, tabs, tags and phrase text all hit.
    const hits = new Set(searchPresets(index, query, Infinity).map((r) => r.preset.id));
    return section.groups
      .flatMap((g) => g.tabs)
      .map((tab) => ({ tab, presets: tab.presets.filter((p) => hits.has(p.id)) }))
      .filter((r) => r.presets.length);
  }, [query, section, index]);

  // Opened from a chip: switch to that preset's group and scroll its tab into view.
  useEffect(() => {
    if (!focus) return;
    const owner = section.groups.find((g) => g.tabs.some((t) => t.id === focus.tabId));
    if (!owner) return;
    setGroupId(owner.id);
    setQuery("");
    // Next tick: the group's tabs must be rendered before one can be scrolled to.
    const timer = setTimeout(() => document.getElementById(tabAnchor(focus.tabId))?.scrollIntoView({ block: "start" }), 0);
    return () => clearTimeout(timer);
  }, [focus, section, setGroupId]);

  // Keyboard and screen-reader users land in the panel when it opens.
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => panelRef.current?.focus(), []);

  // Sections other than this one that do have a match, for the empty state.
  const elsewhere = useMemo(() => {
    if (!results || results.length) return [];
    const hits = new Set(searchPresets(index, query, Infinity).map((r) => r.tab.id));
    return index.library.sections.filter((s) => s.id !== section.id && s.groups.some((g) => g.tabs.some((t) => hits.has(t.id)))).map((s) => s.label);
  }, [results, index, query, section]);

  const tileProps = { selection, intensities, mode, actions, index };

  return (
    <div ref={panelRef} tabIndex={-1} className="panel" role="dialog" aria-label={`${section.label} presets`} style={{ ["--tile" as string]: `${tileSize}px` }}>
      <nav className="panel-nav">
        <div className="panel-title">
          <SectionIcon id={section.id} /> {section.label}
        </div>
        {section.groups.map((g) => {
          const count = g.tabs.reduce((n, t) => n + (selection[t.id]?.length ?? 0), 0);
          const videoOnly = mode === "image" && g.tabs.every(isVideoOnlyTab);
          return (
            <button key={g.id} className={`nav-item ${g.id === group.id && !results ? "active" : ""}`} onClick={() => { setGroupId(g.id); setQuery(""); }}>
              <span className="nav-label">
                {g.label}
                {count > 0 && <span className="badge">{count}</span>}
                {videoOnly && <span className="tag off-tag">Video only</span>}
              </span>
              <span className="nav-desc">{g.description}</span>
            </button>
          );
        })}
      </nav>

      <div className="panel-body">
        <header className="panel-toolbar">
          <input className="search" placeholder={`Search ${section.label.toLowerCase()} presets`} value={query} onChange={(e) => setQuery(e.target.value)} />
          <label className="size-slider" title="Tile size">
            <span className="muted small">Tile size</span>
            <span className="sq sm" />
            <input type="range" aria-label="Tile size" min={TILE.min} max={TILE.max} value={tileSize} onChange={(e) => setTileSize(Number(e.target.value))} />
            <span className="sq lg" />
          </label>
          <button className="link" onClick={() => actions.resetTabs(sectionTabIds, `${section.label.toLowerCase()} `)}>Reset {section.label.toLowerCase()}</button>
          <button className="icon-btn" onClick={onClose} aria-label="Close panel">✕</button>
        </header>

        {!results && group.tabs.length > 1 && (
          <nav className="jump" aria-label={`Jump to a section of ${group.label}`}>
            {group.tabs.map((t) => (
              <button key={t.id} onClick={() => document.getElementById(tabAnchor(t.id))?.scrollIntoView({ block: "start" })}>
                {t.label}
              </button>
            ))}
          </nav>
        )}

        <div className="panel-scroll">
          {results ? (
            results.length ? (
              results.map(({ tab, presets }) => <TabBlock key={tab.id} tab={tab} presets={presets} forceGrid {...tileProps} />)
            ) : (
              <p className="empty">
                No {section.label.toLowerCase()} presets match “{query}”.{elsewhere.length > 0 && ` There are matches under ${elsewhere.join(" and ")}.`}
              </p>
            )
          ) : (
            <GroupBody group={group} {...tileProps} />
          )}
        </div>
      </div>
    </div>
  );
}

const tabAnchor = (tabId: string): string => `tab-${tabId}`;

type TileProps = Pick<Props, "selection" | "intensities" | "mode" | "actions" | "index">;

function GroupBody({ group, ...p }: { group: Group } & TileProps) {
  return (
    <>
      {group.id === "looks" && <LooksRow {...p} />}
      {group.tabs.map((tab) => (
        <TabBlock key={tab.id} tab={tab} presets={tab.presets} {...p} />
      ))}
      {group.id === "palette" && <PaletteForm actions={p.actions} />}
    </>
  );
}

function TabBlock({ tab, presets, forceGrid, ...p }: { tab: Tab; presets: Preset[]; forceGrid?: boolean } & TileProps) {
  const selected = p.selection[tab.id] ?? [];
  const off = p.mode === "image" && isVideoOnlyTab(tab);
  const stepTag = <StepTag tab={tab} mode={p.mode} />;
  if (tab.display === "slider" && !forceGrid)
    return <SliderTab tab={tab} value={selected[0] ?? null} mode={p.mode} tag={stepTag} onChange={(id) => p.actions.set(tab.id, id)} />;
  return (
    <section id={tabAnchor(tab.id)} className={`tab-block ${off ? "tab-off" : ""}`}>
      <h3 className="tab-heading">
        {tab.label}
        <span className="hint">{tab.selection === "single" ? "Pick one" : "Pick any"}</span>
        {stepTag}
        {off && <span className="tag off-tag">Video only · ignored for images</span>}
        {selected.length > 0 && (
          <button className="link small" onClick={() => p.actions.resetTabs([tab.id], `${tab.label.toLowerCase()} `)}>Clear</button>
        )}
      </h3>
      <div className="grid">
        {presets.map((preset) => (
          <PresetTile key={preset.id} tab={tab} preset={preset} selected={selected.includes(preset.id)} {...p} />
        ))}
      </div>
    </section>
  );
}

function StepTag({ tab, mode }: { tab: Tab; mode: Mode }) {
  if (mode !== "keyframe") return null;
  const role = keyframeRole(tab);
  return <span className={`tag step-tag step-${role}`}>{STEP_TITLE[role]}</span>;
}

function PresetTile({ tab, preset, selected, selection: _s, intensities, mode, actions, index }: { tab: Tab; preset: Preset; selected: boolean } & TileProps) {
  const isCustom = preset.tags?.includes("custom");
  const off = mode === "image" && !supportsOutput(tab, preset, "image");
  const phrase = mode === "image" ? (preset.stillPhrase ?? preset.phrase) : preset.phrase;
  // A preset whose own step differs from its tab's (e.g. a video-only blocking in a "both" tab).
  const ownRole = mode === "keyframe" && keyframeRole(tab, preset) !== keyframeRole(tab) ? keyframeRole(tab, preset) : null;
  const value = intensities[preset.id] ?? DEFAULT_INTENSITY;
  const band = intensityBand(index.library.intensityBands, value);
  return (
    <div className={`tile ${selected ? "selected" : ""} ${off ? "off" : ""}`}>
      <button
        className="tile-hit"
        onClick={() => actions.toggle(tab, preset.id)}
        aria-pressed={selected}
        aria-label={preset.label}
        disabled={off && !selected}
        title={off ? `Video only: not used for images. ${phrase}` : phrase}
      >
        <TileMedia tab={tab} preset={preset} />
        {selected && <span className="check">✓</span>}
        {off && <span className="tile-flag">Video only</span>}
        {ownRole && <span className="tile-flag">Step {STEP_SHORT[ownRole]} only</span>}
      </button>
      <div className="tile-label">
        <span>{preset.label}</span>
        {isCustom && (
          <button className="link small danger" onClick={() => { if (window.confirm(`Delete the palette “${preset.label}”? This cannot be undone.`)) actions.deletePalette(preset.id); }}>Delete</button>
        )}
      </div>
      {preset.swatches && (
        <span className="swatches">
          {preset.swatches.map((c, i) => <i key={`${c}-${i}`} style={{ background: c }} />)}
        </span>
      )}
      {tab.kind === "movement" && selected && !off && (
        <label className="intensity">
          <input type="range" min={0} max={100} value={value} onChange={(e) => actions.setIntensity(preset.id, Number(e.target.value))} />
          <span>{band.label}</span>
        </label>
      )}
    </div>
  );
}

function SliderTab({
  tab,
  value,
  mode,
  tag,
  onChange,
}: {
  tab: Tab;
  value: string | null;
  mode: Mode;
  tag: React.ReactNode;
  onChange: (id: string | null) => void;
}) {
  const stops: (Preset | null)[] = [null, ...tab.presets];
  const pos = Math.max(0, stops.findIndex((s) => (s?.id ?? null) === value));
  const current = stops[pos];
  const still = current ? tileStill(tab, current) : undefined;
  const phrase = (mode === "image" ? current?.stillPhrase ?? current?.phrase : current?.phrase) ?? "Auto — the model chooses.";
  const deg = tab.id === "lensFocal" ? focalDegrees(value) : null;
  return (
    <section id={tabAnchor(tab.id)} className="slider-tab">
      {tab.id === "lensFocal" ? (
        // Large still with the field of view drawn over it, beside a card with the angle and wording.
        <div className="focal-visual">
          <figure className="focal-hero">
            {still ? (
              <>
                <img src={still} alt={`${current?.label} preview`} />
                {deg !== null && <FovOverlay deg={deg} />}
              </>
            ) : (
              <div className="focal-hero-empty">
                <FocalDiagram presetId={value} />
              </div>
            )}
          </figure>
          <aside className="focal-card">
            <strong className="focal-deg">{deg !== null ? `${deg}°` : "Auto"}</strong>
            <FocalDiagram presetId={value} bare />
            <p className="slider-phrase">{phrase}</p>
          </aside>
        </div>
      ) : (
      <div className="slider-visual">
        {still ? (
          <img className="slider-still" src={still} alt={`${current?.label} preview`} />
        ) : tab.id === "lensFocal" ? (
          <FocalDiagram presetId={value} />
        ) : (
          <ApertureDiagram presetId={value} />
        )}
        <p className="slider-phrase">{phrase}</p>
      </div>
      )}
      <div className="slider-row">
        <span className="slider-name">{tab.label}</span>
        {tag}
        <strong>{current?.label ?? "Auto"}</strong>
      </div>
      <input
        className="notched"
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={pos}
        onChange={(e) => onChange(stops[Number(e.target.value)]?.id ?? null)}
        aria-label={tab.label}
      />
      <div className="notch-labels">
        {stops.map((s, i) => (
          <button key={s?.id ?? "auto"} className={i === pos ? "on" : ""} onClick={() => onChange(s?.id ?? null)}>
            {s?.label ?? "Auto"}
          </button>
        ))}
      </div>
    </section>
  );
}

function LooksRow({ index, actions, selection }: TileProps) {
  const [filter, setFilter] = useState<"all" | "curated" | "custom">("all");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bundles = index.library.bundles.filter((b) => (filter === "all" ? true : filter === "custom" ? b.custom : !b.custom));
  const hasSelection = Object.keys(selection).length > 0;

  const save = () => {
    const err = actions.saveLook(name);
    if (err) setError(err);
    else { setNaming(false); setName(""); setError(null); }
  };

  return (
    <section className="tab-block">
      <h3 className="tab-heading">
        Saved looks
        <span className="filters">
          {(["all", "curated", "custom"] as const).map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>
          ))}
        </span>
      </h3>
      <div className="looks">
        <div className="look new">
          {naming ? (
            <form onSubmit={(e) => { e.preventDefault(); save(); }}>
              <input autoFocus placeholder="Look name" maxLength={LOOK_NAME_MAX} value={name} onChange={(e) => { setName(e.target.value); setError(null); }} />
              <div className="row">
                <button type="submit" className="btn small" disabled={!name.trim()}>Save</button>
                <button type="button" className="link small" onClick={() => { setNaming(false); setError(null); }}>Cancel</button>
              </div>
              {error && <p className="error">{error}</p>}
            </form>
          ) : (
            <button className="new-btn" disabled={!hasSelection} onClick={() => setNaming(true)} title={hasSelection ? "" : "Select some presets first"}>
              <span>＋</span> Save current as look
            </button>
          )}
        </div>
        {bundles.map((b) => (
          <div key={b.id} className={`look ${isBundleApplied(selection, b) ? "active" : ""}`}>
            <button className="look-hit" aria-pressed={isBundleApplied(selection, b)} title={isBundleApplied(selection, b) ? "Applied. Click to remove it." : "Click to apply. Replaces the look in use."} onClick={() => actions.applyBundle(b)}>
              <strong>{b.label}{isBundleApplied(selection, b) && <span className="tag applied">Applied</span>}</strong>
              {b.description && <span className="nav-desc">{b.description}</span>}
              <span className="look-chips">
                {Object.values(b.selection).flat().map((id) => (
                  <i key={id}>{index.byPresetId.get(id)?.preset.label ?? id}</i>
                ))}
              </span>
            </button>
            {b.custom && <button className="link small danger" onClick={() => { if (window.confirm(`Delete the look “${b.label}”? This cannot be undone.`)) actions.deleteLook(b.id); }}>Delete</button>}
          </div>
        ))}
        {!bundles.length && <p className="empty">No {filter} looks yet.</p>}
      </div>
    </section>
  );
}

function PaletteForm({ actions }: { actions: PanelActions }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [colors, setColors] = useState<string[]>(["#E8D5B7", "#C2683F", "#1F3A4D"]);
  const [errors, setErrors] = useState<string[]>([]);
  const live = validatePalette(name || "x", colors);
  const used = colors.map(normalizeHex);
  const spare = SPARE_COLORS.find((c) => !used.includes(c)) ?? SPARE_COLORS[0];

  const save = () => {
    const errs = actions.savePalette(name, colors);
    setErrors(errs);
    if (!errs.length) { setOpen(false); setName(""); }
  };

  if (!open)
    return (
      <button className="btn ghost wide" onClick={() => setOpen(true)}>＋ New custom palette</button>
    );
  return (
    <section className="palette-form">
      <h3 className="tab-heading">New palette</h3>
      <input placeholder="Palette name" maxLength={128} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="color-list">
        {colors.map((c, i) => (
          <div key={i} className="color-row">
            <input type="color" value={normalizeHex(c) ?? "#000000"} onChange={(e) => setColors(colors.map((x, j) => (j === i ? e.target.value.toUpperCase() : x)))} />
            <input className="hex" value={c} onChange={(e) => setColors(colors.map((x, j) => (j === i ? e.target.value : x)))} />
            <button className="icon-btn" onClick={() => setColors(colors.filter((_, j) => j !== i))} aria-label="Remove colour">✕</button>
          </div>
        ))}
      </div>
      <div className="swatch-preview">{colors.map((c, i) => <i key={i} style={{ background: normalizeHex(c) ?? "transparent" }} />)}</div>
      <div className="row">
        <button className="btn ghost small" disabled={colors.length >= 12} onClick={() => setColors([...colors, spare])}>Add colour</button>
        <span className="spacer" />
        <button className="link small" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn small" onClick={save} disabled={!name.trim() || live.length > 0}>Save palette</button>
      </div>
      {(errors.length ? errors : name ? live : []).map((e) => <p key={e} className="error">{e}</p>)}
    </section>
  );
}

export function SectionIcon({ id }: { id: Section["id"] }) {
  if (id === "camera")
    return (
      <svg viewBox="0 0 24 24" className="sicon" aria-hidden="true"><rect x="2" y="7" width="14" height="11" rx="2" /><path d="M16 11 L22 8 V17 L16 14 Z" /></svg>
    );
  if (id === "scene")
    return (
      <svg viewBox="0 0 24 24" className="sicon" aria-hidden="true"><rect x="3" y="9" width="18" height="12" rx="1.5" /><path d="M3 9 L5 3 L21 5 L20 9" /></svg>
    );
  return (
    <svg viewBox="0 0 24 24" className="sicon color" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="#ff4d6d" /><circle cx="15" cy="9" r="5.5" fill="#3ddc97" /><circle cx="12" cy="14.5" r="5.5" fill="#4d8dff" /></svg>
  );
}
