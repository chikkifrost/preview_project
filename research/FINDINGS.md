# Krea Seedance Studio — Preset Library Teardown

Source: https://www.krea.ai/seedance-studio (explored 2026-11-19, signed out).
The full preset data was extracted from the client JS bundle (chunk `DgcHGtFF.js`, build `80ac5f3bb6401f8c`) into [krea-presets.json](krea-presets.json).

> **Use as reference only.** The preset phrases and preview videos are Krea's content. Use them to learn the structure, granularity and writing style, then write our own phrases and generate our own previews for Creative AI Studio.

## 1. What the user sees

The prompt box has three preset buttons: **Camera**, **Scene**, **Color**. Each opens a panel with a left-hand list of tabs and a grid of video thumbnails on the right. Grid tiles show a looping preview video with a label. The panel also has a tile-size slider, search, and "Reset all".

| UI panel | Left-hand tab | Backing data tabs | Control |
|---|---|---|---|
| Camera | Lens & depth | `shotFocal`, `shotAperture` | Two notched sliders (Auto + values); the preview video swaps per notch |
| Camera | Looks | `shotOptics`, `lookCapture`, `lookTexture` (+ user "custom looks") | Grid with All / Curated / Custom filters and a "+ New look" tile |
| Camera | Movement | `movementShot`, `movementPath`, `cameraMotion` | "Control camera in 3D" tile, preset grid, and per-move **intensity sliders** (e.g. Tilt ↑/↓, Shake: Subtle → Extreme) |
| Scene | Style / Structure / Performance / Lighting | `sceneMood`, `sceneStructure`, `scenePacing`, `scenePerformance`, `sceneBlocking`, `lightingSetup`, `lightingQuality` | Grid |
| Color | Palette | `lookColor` (+ user custom palettes) | Grid; each tile shows **hex swatches** of the grade |

Presets can also be referenced inline in the prompt with `@` (for example `@vid-2`), alongside uploaded references.

## 2. Data model (as shipped)

The data has five sections, each with tabs, and each tab holds presets (Krea calls them "plugins"):

```
Section { id, label, description, tabs: Tab[] }
Tab     { id, label, kind: "preset" | "movement", plugins: Preset[], modelReference? }
Preset  { id, label, phrase, preview(mp4 url), constraint?, paletteHexCodes? }
```

| Section | Tabs (count) |
|---|---|
| Scene: "Story and performance" | Mood 9 · Structure 7 · Pacing 7 · Performance 6 · Blocking 8 |
| Frame: "Lens, optics, and stock" | Focal 7 · Aperture 5 · Optics 6 · Shutter/Motion 6 · Capture 9 · Texture 8 |
| Motion: "Camera path and moves" | Shot presets 18 · Path 21 |
| Light: "Setup and quality" | Setup 12 · Quality 5 |
| Color: "Grade and palette" | Color grades 23 |

There are **157 presets** in total, and 149 have a preview video.

**Selection rules.** Some tabs are single-select: Structure, Pacing, Lighting setup and quality, Focal, Aperture, Optics and Color. Choosing a new value replaces the old one. The other tabs are multi-select, up to 32 values each. Values are validated with zod (id max 64 chars).

**Fields that are kind-specific:**
- `constraint` (movement only): a negative or guard clause that keeps the model from mixing up similar moves. Example for Push in: *"a physical translation, not a zoom — the focal length never changes…; no pan, no tilt…"*.
- `paletteHexCodes` (color only): 5 hex codes used for the swatch UI. The Color tab has `modelReference: {mode: "preview-frame", namePrefix: "palette"}`, which means a frame from the preview is also **sent to the model as an image reference** along with the text.

## 3. How presets become a prompt

1. Selecting a preset inserts a token into the prompt text:
   - preset: `<<cp:{tabId}:{presetId}>>`, for example `<<cp:shotFocal:focal_35mm>>`
   - movement: `<<mv:{id}>>` or `<<mv:{id}:{intensity 0–100}>>`
2. At submit time each token is replaced with the preset's `phrase`. A movement also gets its `constraint` and an intensity modifier:

| Intensity | Band | Modifier appended |
|---|---|---|
| 0–19 | Subtle | "dialed to barely perceptible…" |
| 20–39 | Gentle | "dialed down — gentler, smaller, slower…" |
| 40–60 | Moderate | *(none; default 50)* |
| 61–80 | Strong | "dialed up — faster, larger, more forceful…" |
| 81–100 | Extreme | "dialed to the extreme…" |

3. Whitespace is collapsed. Image-gen models also get the suffix `cinematic film still, dramatic lighting, shallow focus` unless the prompt already says "cinematic" or "film still".

## 4. How the phrases are written (the useful part)

The phrases are what make the library work. They are long, physical and specific, not single adjectives:
- **They describe the visible result, not just the name.** For example, 75mm becomes "compressed perspective… backgrounds magnified and pulled forward until distant layers stack close behind the subject".
- **They state what must not change.** Lens phrases end with "Locked off." so a lens preset doesn't add camera motion. Movement constraints say "not a zoom", "no pan", and so on.
- **They end with a short summary of the feel**, such as "Honest and observational." or "Surgical, glassy, unforgiving."
- **Each phrase stays within one axis.** Lens phrases talk about perspective, color phrases about grade, motion phrases about the camera path. That lets presets from different tabs stack without contradicting each other.

## 5. Recommendations for the Creative AI Studio preset library

1. **Adopt the 3-layer shape** (Section → Tab → Preset) and add `selection: single|multi` and `kind` on the tab. It is simple and it scales.
2. **Preset schema (proposed):**
   ```ts
   type Preset = {
     id: string; label: string; tabId: string;
     phrase: string;               // positive description, one axis only
     constraint?: string;          // guard clause (movement, maybe all)
     preview?: { video?: string; poster?: string };
     swatches?: string[];          // color
     modelReference?: "preview-frame"; // send preview frame as image ref
     supportsIntensity?: boolean;  // movement-style 0–100 slider
     tags?: string[]; models?: string[]; // per-model availability / overrides
     version: number;
   }
   ```
3. **Keep presets as prompt tokens** (`<<cp:…>>`) until submit. The UI can then show chips, edits are simple, and phrase wording can change server-side without touching saved prompts.
4. **Treat preview videos as part of the product, not decoration.** Shoot each preset against one fixed subject and location (Krea uses the same model in the same warehouse), so the only thing that changes between tiles is the preset.
5. **Support user-made presets from day one**: Custom looks, custom palettes (Krea limits these to 1–12 hex colors and 128-char names), and an All / Curated / Custom filter.
6. **Store the library as data (JSON or a database), not in code.** Krea hard-codes it in the bundle. A JSON/DB source lets us change presets without a deploy and allow per-model phrase overrides.

## Files
- [krea-presets.json](krea-presets.json): all 157 presets with phrases, constraints, swatches and preview URLs, plus the intensity bands and token formats.
