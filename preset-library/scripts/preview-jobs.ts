/**
 * Build the preview-clip job manifest: one job per preset, plus the shared base assets.
 *
 *   npm run previews:jobs   →  previews/jobs.json        (looping clips)
 *                              previews/image-jobs.json  (still posters for the tiles)
 *
 * Every preview prompt is produced by the library's own compilePrompt(), so a tile shows
 * exactly what the preset does in production. Each tab holds every other axis at a fixed
 * baseline, so the preset being previewed is the only thing that changes between tiles.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compilePrompt, defaultIndex as index, supportsOutput, type Selection } from "../src/library";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../previews/jobs.json");

// ------------------------------------------------------------------ canonical scenes

/** Original subject + location. Built to read lens, light and colour changes at thumbnail size. */
const SCENES = {
  hall: {
    still: "A woman in her thirties with short dark hair, wearing a rust-orange wool coat over a cream shirt, stands centred in a vast pale-concrete atrium. Columns recede in rows behind her into deep space; a tall window on the left lets in daylight; a line of warm hanging bulbs runs along the right; a blue door sits at the far end; a green potted tree stands in the midground. The polished floor carries soft reflections. Fine dust hangs in the window light.",
    action: "She slowly turns her head toward the camera and her coat shifts slightly as she settles; dust drifts through the light.",
  },
  hallTwo: {
    still: "In the same pale-concrete atrium, the woman in the rust-orange coat faces a man in a charcoal suit, a few metres apart, columns receding behind them, warm bulbs along the right and a tall window on the left.",
    action: "",
  },
  street: {
    still: "The same woman in the rust-orange wool coat and cream shirt stands in the open stone plaza outside the atrium. A row of trees and street lamps runs down one side, the pale-concrete building with its tall windows rises behind her, and the open sky fills the top of the frame.",
    action: "She looks up at the sky, then back toward the camera.",
  },
  product: {
    still: "A matte black ceramic bottle with a brushed-brass cap stands on a round pale stone plinth in the same concrete atrium, the columns and window softly visible behind it.",
    action: "",
  },
} as const;
type SceneId = keyof typeof SCENES;

// ------------------------------------------------------------------ render strategies

/**
 * generate : text/omni-reference generation from scratch (geometry changes: lens, optics, staging, light)
 * anchored : generation that starts from the shared base still (camera moves, time effects)
 * edit     : video_edit of the shared base clip (look-only changes: grade, texture, format)
 */
type Strategy = "generate" | "anchored" | "edit";

interface TabPlan {
  strategy: Strategy;
  scene: SceneId;
  /** Every other axis is held at this baseline; the tab under test overrides its own entry. */
  baseline: Selection;
  /** Extra direction appended to the scene, when the preset needs specific action to show up. */
  action?: string;
  overrides?: Record<string, { scene?: SceneId; action?: string }>;
}

const FRAME_BASE: Selection = { moveShot: ["shot_locked"], lightSetup: ["light_window"], colorGrade: ["grade_natural"] };
const MOTION_BASE: Selection = { lensFocal: ["focal_28mm"], lightSetup: ["light_window"], colorGrade: ["grade_natural"] };
const SCENE_BASE: Selection = { lensFocal: ["focal_40mm"], colorGrade: ["grade_natural"] };
const ENV_BASE: Selection = { moveShot: ["shot_locked"], lensFocal: ["focal_28mm"], colorGrade: ["grade_natural"] };
const LIGHT_BASE: Selection = { moveShot: ["shot_locked"], lensFocal: ["focal_50mm"], colorGrade: ["grade_natural"] };

const PLAN: Record<string, TabPlan> = {
  envTime: { strategy: "generate", scene: "street", baseline: ENV_BASE },
  envWeather: { strategy: "generate", scene: "street", baseline: ENV_BASE },
  frameSize: { strategy: "generate", scene: "hall", baseline: { ...FRAME_BASE, lensFocal: ["focal_40mm"] } },
  frameAngle: { strategy: "generate", scene: "hall", baseline: { ...FRAME_BASE, lensFocal: ["focal_28mm"] } },
  lensFocal: { strategy: "generate", scene: "hall", baseline: FRAME_BASE },
  lensAperture: { strategy: "generate", scene: "hall", baseline: { ...FRAME_BASE, lensFocal: ["focal_50mm"] } },
  lookOptics: { strategy: "generate", scene: "hall", baseline: { ...FRAME_BASE, lensFocal: ["focal_40mm"] } },
  lookCapture: { strategy: "edit", scene: "hall", baseline: {} },
  lookTexture: { strategy: "edit", scene: "hall", baseline: {} },
  moveShot: {
    strategy: "anchored", scene: "hall", baseline: MOTION_BASE,
    overrides: {
      shot_steadicam: { action: "She walks slowly away from the camera toward the blue door." },
      shot_rack_focus: { action: "The leaves of the green tree fill the near foreground, the woman further back." },
      shot_frozen: { action: "She is frozen mid-spin, coat flared, dust motes suspended in the air." },
    },
  },
  movePath: { strategy: "anchored", scene: "hall", baseline: MOTION_BASE },
  moveTime: {
    strategy: "anchored", scene: "hall", baseline: { ...MOTION_BASE, moveShot: ["shot_locked"] },
    action: "She spins once on the spot, her coat flaring outward, then stops; people cross the far end of the hall.",
  },
  sceneStyle: { strategy: "generate", scene: "hall", baseline: SCENE_BASE, overrides: { style_product: { scene: "product" } } },
  sceneStructure: { strategy: "generate", scene: "hall", baseline: SCENE_BASE },
  scenePacing: { strategy: "generate", scene: "hall", baseline: SCENE_BASE, action: "She walks across the hall, pauses at a column, then looks back." },
  scenePerformance: {
    strategy: "generate", scene: "hall", baseline: { ...SCENE_BASE, moveShot: ["shot_locked"] },
    action: "She receives news she did not expect.",
    overrides: { perf_product: { scene: "product", action: "A hand enters and lifts the bottle." } },
  },
  sceneBlocking: {
    strategy: "generate", scene: "hall", baseline: { ...SCENE_BASE, moveShot: ["shot_locked"], lensFocal: ["focal_28mm"] },
    overrides: { block_two_person: { scene: "hallTwo" } },
  },
  lightSetup: { strategy: "generate", scene: "hall", baseline: LIGHT_BASE },
  lightQuality: { strategy: "generate", scene: "hall", baseline: { ...LIGHT_BASE, lightSetup: ["light_softbox"] } },
  colorGrade: { strategy: "edit", scene: "hall", baseline: {} },
};

// ------------------------------------------------------------------ models + clip spec

const MODEL = "seedance_2_5";
const CLIP = { aspect_ratio: "16:9", duration: 5, resolution: "720p", generate_audio: false } as const;

/** Ids of the two shared assets every other job depends on. */
const BASE_CLIP = "base_hall_clip";
const BASE_STILL = "base_hall_still";

interface Job {
  id: string;
  tabId: string | null;
  presetId: string | null;
  strategy: Strategy | "base";
  model: string;
  params: Record<string, unknown>;
  prompt: string;
  inputs: { start_image?: string; video_reference?: string; image_references?: string[] };
  dependsOn: string[];
  output: { video: string; poster: string };
  status: "todo";
}

const out = (id: string) => ({ video: `previews/clips/${id}.mp4`, poster: `previews/posters/${id}.webp` });
const sceneText = (scene: SceneId, action?: string) => [SCENES[scene].still, action ?? SCENES[scene].action].filter(Boolean).join(" ");

const jobs: Job[] = [];

// 1. Base clip: neutral everything. Used as the edit source and (first frame) as the anchor still.
jobs.push({
  id: BASE_CLIP, tabId: null, presetId: null, strategy: "base", model: MODEL,
  params: { mode: "t2v", ...CLIP },
  prompt: compilePrompt(index, { prompt: sceneText("hall"), selection: { ...FRAME_BASE, lensFocal: ["focal_28mm"] } }).text,
  inputs: {}, dependsOn: [], output: out(BASE_CLIP), status: "todo",
});
jobs.push({
  id: BASE_STILL, tabId: null, presetId: null, strategy: "base", model: "ffmpeg",
  params: { extract: "first-frame" }, prompt: "", inputs: { video_reference: BASE_CLIP },
  dependsOn: [BASE_CLIP], output: { video: "", poster: `previews/base/${BASE_STILL}.png` }, status: "todo",
});

// 2. One job per preset.
for (const tabId of index.library.compileOrder) {
  const tab = index.tabs.get(tabId)!;
  const plan = PLAN[tabId];
  if (!plan) throw new Error(`No preview plan for tab ${tabId}`);
  for (const preset of tab.presets) {
    const o = plan.overrides?.[preset.id] ?? {};
    const scene = o.scene ?? plan.scene;
    const id = `${tabId}__${preset.id}`;

    if (plan.strategy === "edit") {
      jobs.push({
        id, tabId, presetId: preset.id, strategy: "edit", model: MODEL,
        params: { mode: "video_edit", resolution: CLIP.resolution, generate_audio: false },
        prompt: `Change only the look of this video. Keep the content, framing, timing and motion exactly as they are. ${preset.phrase}`,
        inputs: { video_reference: BASE_CLIP }, dependsOn: [BASE_CLIP], output: out(id), status: "todo",
      });
      continue;
    }

    const selection: Selection = { ...plan.baseline, [tabId]: [preset.id] };
    // Moves are previewed at full strength so they read on a small tile.
    const intensities = tab.kind === "movement" ? { [preset.id]: 70 } : {};
    const prompt = compilePrompt(index, { prompt: sceneText(scene, o.action ?? plan.action), selection, intensities }).text;
    const anchored = plan.strategy === "anchored" && scene === "hall" && !o.action;
    // A per-preset action override (e.g. frozen mid-spin) contradicts the shared still, so it falls back to plain generation.
    jobs.push({
      id, tabId, presetId: preset.id, strategy: anchored ? "anchored" : "generate", model: MODEL,
      params: { mode: anchored ? "omni_reference" : "t2v", ...CLIP },
      prompt,
      inputs: anchored ? { start_image: BASE_STILL } : {},
      dependsOn: anchored ? [BASE_STILL] : [],
      output: out(id), status: "todo",
    });
  }
}

const summary = jobs.reduce<Record<string, number>>((m, j) => ((m[j.strategy] = (m[j.strategy] ?? 0) + 1), m), {});
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), clip: CLIP, summary, jobs }, null, 2));
console.log(`${jobs.length} jobs →`, OUT);
console.log(summary);

// ------------------------------------------------------------------ still posters for the tiles

/**
 * One still per preset that can show in a still (camera moves, timing and pacing are skipped).
 * Consistency comes from reference images rather than from text: a two-panel character sheet
 * and an empty location plate go in with every fresh generation, and look-only presets are
 * edits of one shared base image.
 */
const IMAGE_OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../previews/image-jobs.json");
const IMAGE_MODEL = "nano_banana_pro";
const IMAGE = { aspect_ratio: "16:9", resolution: "2k" } as const;
const REF = {
  character: "previews/base/ref_character_sheet.png",
  atrium: "previews/base/ref_atrium_plate.png",
  plaza: "previews/base/ref_plaza_plate.png",
  base: "previews/base/base_atrium.png",
} as const;
/** Who, then where. The product scene has no person in it. */
const SCENE_REFS: Record<SceneId, string[]> = {
  hall: [REF.character, REF.atrium],
  hallTwo: [REF.character, REF.atrium],
  street: [REF.character, REF.plaza],
  product: [REF.atrium],
};
const WHO_WHERE_LEAD =
  "Use the reference images for who and where only: the woman's face, hair and outfit from the character sheet, and the location from the empty plate. Do not copy their framing, pose or lighting; follow the description below.";
const WHERE_LEAD = "Use the reference image for the location only. Do not copy its framing or lighting; follow the description below.";
const EDIT_LEAD = "Change only the look of this photograph. Keep the woman, the place, the framing and every object exactly as they are.";

/** First batch to generate and review before the full run: one preset per tab, plus the cases a fixed plate makes hard. */
const PILOT = new Set([
  "sceneStyle__style_epic", "sceneBlocking__block_away", "envTime__tod_golden", "envWeather__wx_fog",
  "frameSize__size_close", "frameAngle__angle_overhead", "frameAngle__angle_ground",
  "lensFocal__focal_50mm", "lensAperture__aperture_f4", "lookOptics__optics_fisheye",
  "lookTexture__texture_flare", "lightSetup__light_golden_back", "colorGrade__grade_teal_orange",
]);

interface ImageJob {
  id: string;
  tabId: string;
  presetId: string;
  strategy: "generate" | "edit";
  pilot: boolean;
  model: string;
  params: typeof IMAGE;
  prompt: string;
  /** Files to attach, in order. */
  references: string[];
  output: string;
  status: "todo";
}

const imageJobs: ImageJob[] = [];
for (const tabId of index.library.compileOrder) {
  const tab = index.tabs.get(tabId)!;
  const plan = PLAN[tabId];
  for (const preset of tab.presets) {
    if (!supportsOutput(tab, preset, "image")) continue;
    const id = `${tabId}__${preset.id}`;
    const common = { id, tabId, presetId: preset.id, pilot: PILOT.has(id), model: IMAGE_MODEL, params: IMAGE, output: `previews/posters/${id}.png`, status: "todo" as const };

    if (plan.strategy === "edit") {
      imageJobs.push({ ...common, strategy: "edit", prompt: `${EDIT_LEAD} ${preset.stillPhrase ?? preset.phrase}`, references: [REF.base] });
      continue;
    }
    const o = plan.overrides?.[preset.id] ?? {};
    const scene = o.scene ?? plan.scene;
    // Only an action written for this tab or preset; the scene's default action describes motion.
    const description = [SCENES[scene].still, o.action ?? plan.action].filter(Boolean).join(" ");
    const compiled = compilePrompt(index, { prompt: description, selection: { ...plan.baseline, [tabId]: [preset.id] }, output: "image" }).text;
    imageJobs.push({ ...common, strategy: "generate", prompt: `${scene === "product" ? WHERE_LEAD : WHO_WHERE_LEAD} ${compiled}`, references: SCENE_REFS[scene] });
  }
}

const unknownPilot = [...PILOT].filter((id) => !imageJobs.some((j) => j.id === id));
if (unknownPilot.length) throw new Error(`Pilot names presets with no image job: ${unknownPilot.join(", ")}`);

const imageSummary = imageJobs.reduce<Record<string, number>>((m, j) => ((m[j.strategy] = (m[j.strategy] ?? 0) + 1), m), {});
writeFileSync(IMAGE_OUT, JSON.stringify({ generatedAt: new Date().toISOString(), image: IMAGE, summary: imageSummary, pilot: PILOT.size, jobs: imageJobs }, null, 2));
console.log(`${imageJobs.length} image jobs (${PILOT.size} in the pilot) →`, IMAGE_OUT);
console.log(imageSummary);
