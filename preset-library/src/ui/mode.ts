import type { KeyframeRole } from "../library";

/** What the user is making. "keyframe" = a still first, then a video that starts on it. */
export type Mode = "video" | "image" | "keyframe";

export const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "video", label: "Video", hint: "One prompt for a video model." },
  { id: "image", label: "Image", hint: "One prompt for an image model. Camera moves, timing and pacing are ignored." },
  { id: "keyframe", label: "Keyframe → Video", hint: "Two prompts: a still for an image model, then the motion that animates it." },
];

export const STEP_SHORT: Record<KeyframeRole, string> = { still: "1", motion: "2", both: "1+2" };
export const STEP_TITLE: Record<KeyframeRole, string> = {
  still: "Step 1 · still",
  motion: "Step 2 · motion",
  both: "Both steps",
};
