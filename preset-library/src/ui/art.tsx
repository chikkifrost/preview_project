import type { Preset, Tab } from "../library";

/**
 * Placeholder tile art until real preview clips exist.
 * If a preset has preview.video, the real clip is shown instead.
 */

const TAB_HUES: Record<string, number> = {
  sceneStyle: 18, sceneStructure: 200, scenePacing: 160, scenePerformance: 330, sceneBlocking: 280,
  envTime: 25, envWeather: 205,
  frameSize: 120, frameAngle: 100,
  lensFocal: 210, lensAperture: 45, lookOptics: 190, lookCapture: 30, lookTexture: 300,
  moveShot: 250, movePath: 230, moveTime: 140, lightSetup: 40, lightQuality: 55,
};

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export function tileBackground(tab: Tab, preset: Preset): string {
  if (preset.preview?.gradient) return preset.preview.gradient;
  if (preset.swatches?.length) {
    const s = preset.swatches;
    return `linear-gradient(135deg, ${s.map((c, i) => `${c} ${Math.round((i / Math.max(s.length - 1, 1)) * 100)}%`).join(", ")})`;
  }
  const base = TAB_HUES[tab.id] ?? hash(tab.id) % 360;
  const h = (base + (hash(preset.id) % 50) - 25 + 360) % 360;
  return `radial-gradient(120% 90% at 20% 15%, hsl(${h} 45% 34%) 0%, hsl(${(h + 30) % 360} 35% 16%) 55%, hsl(${h} 25% 8%) 100%)`;
}

/**
 * Tile stills bundled with the app, keyed "<tabId>__<presetId>". Dropping a file into
 * src/assets/previews/ is all it takes for a tile to show it (`npm run previews:tiles` builds them
 * from previews/posters/). A preset's own `preview` data, when set, wins over these.
 */
const LOCAL_STILLS = Object.fromEntries(
  Object.entries(import.meta.glob<string>("../assets/previews/*.jpg", { eager: true, query: "?url", import: "default" })).map(
    ([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".jpg".length), url],
  ),
);

/** The still a tile shows, if it has one. */
export function tileStill(tab: Tab, preset: Preset): string | undefined {
  return preset.preview?.poster ?? LOCAL_STILLS[`${tab.id}__${preset.id}`];
}

export function TileMedia({ tab, preset }: { tab: Tab; preset: Preset }) {
  if (preset.preview?.video)
    return <video className="tile-media" src={preset.preview.video} poster={preset.preview.poster} muted loop autoPlay playsInline />;
  const still = tileStill(tab, preset);
  // Decorative: the tile's button already carries the preset's name.
  if (still) return <img className="tile-media" src={still} alt="" loading="lazy" />;
  return (
    <div className="tile-media" style={{ background: tileBackground(tab, preset) }}>
      {tab.kind === "movement" ? <MoveGlyph id={preset.id} /> : <span className="tile-mono">{monogram(preset.label)}</span>}
    </div>
  );
}

function monogram(label: string): string {
  const m = label.match(/^(\d+mm|f\/[\d.]+)/i);
  if (m) return m[1];
  return label
    .split(/[\s&/-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** Arrow glyph that sketches the camera move inside a frame. */
export function MoveGlyph({ id }: { id: string }) {
  const k = id.replace(/^(path|shot)_/, "");
  const arrow = (d: string) => <path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#ah)" />;
  let body: JSX.Element;
  if (/orbit/.test(k)) body = <>{arrow(k.includes("left") ? "M70 62 A30 12 0 1 1 72 46" : "M30 62 A30 12 0 1 0 28 46")}<circle cx="50" cy="52" r="5" fill="currentColor" /></>;
  else if (/push|slow_push|zoom_in/.test(k)) body = <>{arrow("M50 72 L50 36")}<rect x="38" y="20" width="24" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /></>;
  else if (/pull|zoom_out/.test(k)) body = <>{arrow("M50 36 L50 72")}<rect x="38" y="20" width="24" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" /></>;
  else if (/left/.test(k)) body = arrow(k.includes("pan") ? "M66 34 Q50 58 32 50" : "M70 50 L30 50");
  else if (/right/.test(k)) body = arrow(k.includes("pan") ? "M34 34 Q50 58 68 50" : "M30 50 L70 50");
  else if (/up|rise|crane/.test(k)) body = arrow(k.includes("tilt") ? "M40 70 Q62 54 52 28" : "M50 72 L50 30");
  else if (/down|descend/.test(k)) body = arrow(k.includes("tilt") ? "M40 30 Q62 46 52 72" : "M50 30 L50 72");
  else if (/handheld|shake/.test(k)) body = <path d="M24 52 L34 44 L42 58 L52 42 L60 58 L68 46 L76 52" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />;
  else if (/whip/.test(k)) body = <>{arrow("M28 50 L72 50")}<path d="M28 42 L60 42 M28 58 L60 58" stroke="currentColor" strokeWidth="1.5" opacity=".6" /></>;
  else if (/locked/.test(k)) body = <><rect x="34" y="36" width="32" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="3" /><path d="M42 58 L36 74 M58 58 L64 74 M50 58 L50 74" stroke="currentColor" strokeWidth="2.5" /></>;
  else if (/fpv/.test(k)) body = arrow("M22 70 Q40 30 56 56 T80 30");
  else if (/vertigo/.test(k)) body = <><circle cx="50" cy="50" r="6" fill="currentColor" /><rect x="30" y="34" width="40" height="32" fill="none" stroke="currentColor" strokeWidth="2" /><rect x="18" y="24" width="64" height="52" fill="none" stroke="currentColor" strokeWidth="2" opacity=".5" /></>;
  else if (/rack/.test(k)) body = <><circle cx="36" cy="58" r="10" fill="none" stroke="currentColor" strokeWidth="3" opacity=".45" /><circle cx="64" cy="42" r="10" fill="none" stroke="currentColor" strokeWidth="3" /></>;
  else if (/frozen/.test(k)) body = <>{arrow("M28 64 A26 14 0 0 0 74 60")}<path d="M50 30 L50 50 M40 40 L60 40 M43 33 L57 47 M57 33 L43 47" stroke="currentColor" strokeWidth="2.5" /></>;
  else if (/steadicam/.test(k)) body = <>{arrow("M26 66 Q50 40 74 46")}<circle cx="74" cy="40" r="4" fill="currentColor" /></>;
  else body = arrow("M30 60 Q50 30 70 50");
  return (
    <svg className="move-glyph" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <marker id="ah" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
        </marker>
      </defs>
      {body}
    </svg>
  );
}

const FOCAL_DEG: Record<string, number> = {
  focal_10mm: 130, focal_18mm: 100, focal_28mm: 75, focal_40mm: 56, focal_50mm: 46, focal_85mm: 28, focal_135mm: 18, focal_macro: 24,
};

/** Horizontal field of view, in degrees, for a focal length preset (null = Auto). */
export function focalDegrees(presetId: string | null): number | null {
  return presetId ? FOCAL_DEG[presetId] ?? 46 : null;
}

/** Field-of-view wedge for the focal length slider. `bare` drops the caption (the card shows the angle). */
export function FocalDiagram({ presetId, bare = false }: { presetId: string | null; bare?: boolean }) {
  const deg = focalDegrees(presetId) ?? 60;
  const r = 110;
  const a = ((deg / 2) * Math.PI) / 180;
  const x = Math.sin(a) * r;
  const y = Math.cos(a) * r;
  // Dashed guides carry the wedge's edges past the arc, as on a lens chart.
  const gx = Math.sin(a) * (r + 22);
  const gy = Math.cos(a) * (r + 22);
  return (
    <svg viewBox={bare ? "-130 -12 260 132" : "-130 -20 260 140"} className="diagram" aria-hidden="true">
      {bare && (
        <path d={`M${-x} ${110 - y} L${-gx} ${110 - gy} M${x} ${110 - y} L${gx} ${110 - gy}`} className="diagram-guide" />
      )}
      <path d={`M0 110 L${-x} ${110 - y} A${r} ${r} 0 0 1 ${x} ${110 - y} Z`} className="diagram-fill" style={{ transition: "d .3s" }} />
      <rect x="-12" y="104" width="24" height="14" rx="3" className="diagram-solid" />
      {!bare && <text x="0" y="-4" textAnchor="middle" className="diagram-text">{presetId ? `${deg}° field of view` : "Auto"}</text>}
    </svg>
  );
}

/**
 * Field-of-view guides drawn over a focal length still: two dashed rays from the camera at the
 * bottom centre, an arc between them and the angle as a label. The viewBox matches the still's
 * 16:9 frame, so the angle is drawn true.
 */
export function FovOverlay({ deg }: { deg: number }) {
  const a = ((deg / 2) * Math.PI) / 180;
  const cx = 80;
  const cy = 92;
  const ray = 120;
  const r = 70;
  const end = (len: number, side: 1 | -1) => `${cx + side * Math.sin(a) * len} ${cy - Math.cos(a) * len}`;
  return (
    <svg className="fov-overlay" viewBox="0 0 160 90" aria-hidden="true">
      <path d={`M${cx} ${cy} L${end(ray, -1)} M${cx} ${cy} L${end(ray, 1)}`} className="fov-ray" />
      <path d={`M${end(r, -1)} A${r} ${r} 0 0 1 ${end(r, 1)}`} className="fov-arc" />
      <text x={cx} y="10" textAnchor="middle" className="fov-label">{deg}° FOV</text>
    </svg>
  );
}

const APERTURE_OPEN: Record<string, number> = { aperture_f1_2: 1, aperture_f2: 0.78, aperture_f4: 0.55, aperture_f8: 0.34, aperture_f16: 0.18 };

/** Iris diagram for the aperture slider; also hints depth of field. */
export function ApertureDiagram({ presetId }: { presetId: string | null }) {
  const open = presetId ? APERTURE_OPEN[presetId] ?? 0.5 : 0.6;
  const blades = 7;
  const pts = Array.from({ length: blades }, (_, i) => {
    const t = (i / blades) * Math.PI * 2;
    return `${Math.cos(t) * 46 * open},${Math.sin(t) * 46 * open}`;
  }).join(" ");
  const blur = open * 6; // wider aperture → blurrier background
  return (
    <svg viewBox="-130 -60 260 120" className="diagram" aria-hidden="true">
      <g transform="translate(-60 0)">
        <circle r="50" className="diagram-ring" />
        <polygon points={pts} className="diagram-fill-strong" />
      </g>
      <defs>
        <filter id="dof"><feGaussianBlur stdDeviation={blur} /></filter>
      </defs>
      <g transform="translate(60 0)">
        <rect x="-45" y="-40" width="90" height="80" rx="6" className="diagram-ring" />
        <g filter="url(#dof)">
          <circle cx="-22" cy="-18" r="7" className="diagram-solid" opacity=".6" />
          <circle cx="24" cy="-20" r="9" className="diagram-solid" opacity=".6" />
          <circle cx="20" cy="22" r="6" className="diagram-solid" opacity=".6" />
        </g>
        <circle cx="0" cy="4" r="14" className="diagram-solid" />
      </g>
    </svg>
  );
}
