/**
 * Preset library schema.
 *
 * Library → Section (a panel: Camera / Scene / Color)
 *         → Group   (left-hand nav entry inside the panel)
 *         → Tab     (one selectable axis, e.g. focal length)
 *         → Preset  (one value on that axis, carrying the prompt phrase)
 *
 * Framework-free: nothing in src/library imports React.
 */

export type TabKind = "preset" | "movement";
export type SelectionMode = "single" | "multi";
export type TabDisplay = "grid" | "slider";
/** What is being generated: a video clip or a single still image. */
export type OutputKind = "video" | "image";
/**
 * Where a tab lands in the keyframe workflow (still image first, then animate it):
 *   still  → only the keyframe image prompt (look, lens, light, colour)
 *   motion → only the animation prompt (camera moves, timing, pacing)
 *   both   → both prompts (style, performance, blocking: the still uses stillPhrase)
 */
export type KeyframeRole = "still" | "motion" | "both";

export interface PresetPreview {
  /** Looping preview clip. Optional until we shoot our own. */
  video?: string;
  poster?: string;
  /** CSS gradient used as a stand-in tile until real media exists. */
  gradient?: string;
}

export interface Preset {
  id: string;
  label: string;
  /** Positive description appended to the prompt. One axis only. */
  phrase: string;
  /**
   * Wording for still images, when `phrase` describes action over time
   * ("walks toward the camera" → "caught mid-stride"). Absent = `phrase` works for both.
   */
  stillPhrase?: string;
  /** Narrow the tab's outputs for this preset (e.g. a video-only blocking). Absent = tab's outputs. */
  outputs?: OutputKind[];
  /** Guard clause that rules out look-alike results (mainly camera moves). */
  constraint?: string;
  /** Hex swatches for colour grades. */
  swatches?: string[];
  preview?: PresetPreview;
  tags?: string[];
  /** Restrict to specific generation models; absent = all models. */
  models?: string[];
}

export interface Tab {
  id: string;
  label: string;
  kind: TabKind;
  selection: SelectionMode;
  display: TabDisplay;
  /** "preview-frame": also send the preset's preview frame as an image reference. */
  modelReference?: "preview-frame";
  /** Outputs this tab applies to. Absent = both video and image. */
  outputs?: OutputKind[];
  /** Keyframe step this tab feeds. Absent = "motion" for video-only tabs, otherwise "still". */
  keyframe?: KeyframeRole;
  presets: Preset[];
}

export interface Group {
  id: string;
  label: string;
  description: string;
  tabs: Tab[];
}

export interface Section {
  id: "camera" | "scene" | "color";
  label: string;
  description: string;
  groups: Group[];
}

export interface IntensityBand {
  /** Inclusive upper bound on a 0–100 scale. */
  max: number;
  label: string;
  /** Modifier added to a movement phrase; null = default strength, add nothing. */
  phrase: string | null;
}

/** A saved combination of presets ("look"). */
export interface Bundle {
  id: string;
  label: string;
  description?: string;
  selection: Selection;
  custom?: boolean;
}

export interface Library {
  version: number;
  sections: Section[];
  intensityBands: IntensityBand[];
  bundles: Bundle[];
  /** Order in which tabs are emitted into the compiled prompt. */
  compileOrder: string[];
  /**
   * Pairs that contradict each other when used together. Each side is a preset id,
   * or a tab id meaning "any other preset in that tab". Compiling both adds a warning.
   */
  conflicts?: [string, string][];
}

/** tabId → selected preset ids (single-select tabs hold at most one). */
export type Selection = Record<string, string[]>;
/** movement preset id → intensity 0–100 (absent = 50). */
export type Intensities = Record<string, number>;
