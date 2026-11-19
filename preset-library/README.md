# Preset Library (prototype)

Camera / Scene / Color presets that compile into a structured generation prompt for **video**, **still images**, or a **keyframe → video** pair.
Prototype for Creative AI Studio. Modelled on the Krea Seedance Studio teardown in [../research/FINDINGS.md](../research/FINDINGS.md). All preset text in this repo is original.

```bash
npm install
npm run dev        # http://localhost:5178
npm test           # library unit tests
npm run typecheck
```

## Layout

```
src/library/            ← framework-free core: copy this into the real app
  types.ts              schema: Library → Section → Group → Tab → Preset
  data/library.json     126 presets, 4 curated looks, intensity bands
  library.ts            indexing, validation, selection rules, bundles, search
  compiler.ts           prompt tokens + compilePrompt()
  custom.ts             user palettes and saved looks
  index.ts              loadLibrary() / defaultIndex
src/ui/, src/App.tsx    React prototype UI (mode switch, panel, chips, @-mentions, inspector)
```

## Integrating

```ts
import { loadLibrary, indexLibrary, compilePrompt, compileKeyframe } from "./library";

const index = indexLibrary(loadLibrary(await fetch("/api/presets").then((r) => r.json())));

const { text, references, warnings } = compilePrompt(index, {
  prompt: "A lone dancer on a rooftop at dusk",
  selection: { lensFocal: ["focal_85mm"], moveShot: ["shot_orbit"], colorGrade: ["grade_neon"] },
  intensities: { shot_orbit: 80 },
  model: "seedance-2",            // optional: skips presets limited to other models
});
// text       → final prompt for the model
// references → images to attach (colour grades with modelReference: "preview-frame")

// Still image: same selection, video-only presets dropped with a warning, still wording used.
const image = compilePrompt(index, { prompt: "A lone dancer on a rooftop at dusk", selection, output: "image" });

// Keyframe → video: one selection, two prompts.
const { still: step1, motion: step2 } = compileKeyframe(index, {
  prompt: "A detective in a rain-soaked alley at night",   // the first frame
  motionPrompt: "He lifts his collar and steps out",        // optional; defaults to `prompt`
  selection,
  intensities,
  imageModel: "my-image-model",                             // optional, for `models` filtering
  videoModel: "seedance-2",
});
// step1.text → image model.  step2.text → video model, with the step-1 image attached
// as the start frame (step2.references[0].role === "start-frame").
```

### Output modes

| Mode | What you get | Presets used |
|---|---|---|
| **Video** (`output: "video"`, default) | One prompt for a video model | All |
| **Image** (`output: "image"`) | One prompt for an image model | All except video-only ones (camera moves, paths, time effects, structure, pacing, "enters and exits"). Those are skipped with a warning. |
| **Keyframe → Video** (`compileKeyframe`) | Step 1 still prompt + step 2 motion prompt | Each preset goes to the step its tab's `keyframe` role says (below) |

Keyframe roles: lens, looks, lighting and colour go in **step 1 only**. Once they are in the frame, the video model inherits them, and step 2 opens with an instruction to keep them. Moves, paths, time, structure and pacing go in **step 2 only**. Style, performance and blocking go in **both**: the still uses `stillPhrase` ("caught mid-stride"), the motion uses `phrase` ("walks steadily toward the camera"). Nothing is warned about just because it belongs to the other step.

Data fields that drive this, all optional:
- `Tab.outputs` / `Preset.outputs`: `["video"]` marks something video-only. The default is both.
- `Tab.keyframe`: `"still" | "motion" | "both"`. The default is `motion` for video-only tabs, otherwise `still`.
- `Preset.stillPhrase`: wording for images, when `phrase` describes action over time.

`validateLibrary()` rejects inconsistent combinations, such as a `stillPhrase` on a video-only preset or a video-only tab with a `still` role.

Store `mode` (and `motionPrompt`) in the payload next to `selection`. The prototype's Payload tab shows the shape.

Store `{ mode, prompt, selection, intensities }` with each generation, not the compiled text. That way you can re-run it after the phrase wording improves, and the UI can rebuild the chips.

### Rules the compiler applies
- Presets are emitted in `compileOrder`: scene → lens/look → movement → light → colour. The order the user clicks them doesn't matter.
- Single-select tabs keep only the most recent value.
- Camera moves become `Camera movement: <phrase>[, <intensity modifier>]. (<constraint>.)`, where the intensity is 0–100 in 5 bands and 40–60 adds nothing.
- Inline tokens in the prompt (`[[p:tab:id]]`, `[[m:id:75]]`) are expanded where they appear and are not repeated from the selection.
- Each preset phrase covers one aspect only. For example, lens phrases never mention camera movement; that belongs to the Movement tab.

## Next steps
- Generate a preview clip for each preset with one fixed subject and location, then set `preview.video` / `preview.poster`. See [previews/PREVIEW_PLAN.md](previews/PREVIEW_PLAN.md); `npm run previews:jobs` builds the job list.
- Serve `library.json` from the backend or CMS. `loadLibrary()` validates it.
- Store custom palettes and looks per user on the server. The prototype keeps them in `localStorage`.
- Add per-model phrase overrides if some models respond better to different wording.
- 3D camera path control (Krea's "Control camera in 3D").
