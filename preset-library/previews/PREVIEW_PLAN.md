# Preview Clip Plan

We need one short looping clip per preset: **159 clips plus 1 shared base clip**. The job list is generated, not written by hand:

```bash
npm run previews:jobs     # → previews/jobs.json (161 jobs)
```

## 1. Principles

1. **One subject, one location, every tile.** Change only the preset being previewed, so people compare the preset, not the scene.
2. **Every preview uses the real compiled prompt.** Each job prompt comes from `compilePrompt()`, so a tile shows what the preset actually does in production. If a preview looks wrong, the phrase is wrong; fix the phrase, not the preview.
3. **Each tab holds every other setting at a fixed baseline.** Focal-length tiles are all locked-off, window-lit and naturally graded; movement tiles all use 28mm with window light; and so on (see `PLAN` in `scripts/preview-jobs.ts`).
4. **Silent, short, loopable.** Previews are read at thumbnail size in a grid.

## 2. Canonical scene

The scene is an original character in an original location. Every element is there to make a group of presets visible:

| Element | What it reveals |
|---|---|
| Columns receding in rows, plus a tree in the midground | Focal length, aperture and optics (compression, background blur, distortion) |
| Tall window on the left | Light setups, light quality, and depth cues for movement |
| Row of warm bulbs on the right | Flare, halation, bloom, oval anamorphic bokeh, neon and practicals |
| Rust-orange coat, blue door, green tree, cream shirt, skin | Colour grades. Warm, cool and green anchors plus skin show every grade clearly |
| Polished floor and drifting dust | Specular highlights for grades, and motion cues for shutter and time effects |

There are three variant scenes. **Street** (the same woman in the open plaza outside the atrium) is for time of day and weather. **Product** (a black ceramic bottle on a stone plinth) is for the product presets, and **Two-person** (adds a man in a charcoal suit) is for the two-person exchange.

## 3. How each clip is made

| Strategy | How | Tabs | Jobs |
|---|---|---|---|
| **Base** | Text-to-video with all settings neutral, then extract the first frame as the shared still | — | 2 |
| **Edit** | Seedance 2.5 `video_edit` applied to the base clip: "change only the look…" | Colour grade, Format, Texture | 30 |
| **Anchored** | Seedance 2.5 `omni_reference` with the base still as `start_image` | Moves, Path, Time | 29 |
| **Generate** | Seedance 2.5 text-to-video from the compiled prompt | Lens, Aperture, Optics, Scene tabs, Light, and 3 moves with special action | 67 |

Edits are the key to colour, format and texture. All 30 of those tiles share identical footage, so the only visible difference is the look itself. Krea's colour tiles work the same way.

The anchored jobs start every camera move from the same frame, so the first frames match and only the motion differs. Moves are rendered at strength 70 so they read on a small tile.

## 4. Clip spec

| | Generate | Ship |
|---|---|---|
| Model | `seedance_2_5`, `generate_audio: false` | — |
| Size | 16:9, 720p, 5 s | 640×360 H.264 MP4 (`+faststart`) and WebM VP9 |
| Length | 5 s | Trim to the best 3–4 s and crossfade-loop the end into the start |
| File size | — | Aim for ≤ 600 KB per clip; the grid of about 15 tiles stays under ~9 MB |
| Poster | — | 640 px WebP from the most representative frame |

Encode example:

```bash
ffmpeg -ss 0.5 -t 3.5 -i in.mp4 -an -vf scale=640:-2 -c:v libx264 -crf 28 -preset slow -movflags +faststart out.mp4
```

**Colour-grade posters do double duty.** The colour tab has `modelReference: "preview-frame"`, so the poster is the image `compilePrompt()` attaches as a reference at generation time. Pick that frame carefully.

UI playback:
- Lazy-load the clips.
- Autoplay only tiles that are in view, using an IntersectionObserver.
- Show the poster instead of the clip when the user has `prefers-reduced-motion` set.

## 5. Pipeline

| Stage | What | Gate |
|---|---|---|
| **0. Lock the look** | Generate the base clip 3–4 times and pick one. This decides the cast and location for the whole library. | Sign-off on the base clip and still |
| **1. Pilot** | Run 1 preset per tab (16 jobs) as 480p drafts (`draft: true`). Record the credits per job and whether each tab reads correctly. | Every tab's effect is visible on a tile; we have a per-job cost |
| **2. Draft batch** | Run all 126 jobs × 2 variants as drafts. | — |
| **3. Review** | Score each variant against the rubric below and pick one. A preset with no good variant goes back to phrase editing, not to a re-roll. | Every preset has a winner |
| **4. Finalise** | Finalise the winners at 720p (`draft_job_id`). | — |
| **5. Ship** | Encode, upload to our CDN, write `preview.video` and `preview.poster` into `library.json`, then run `npm test`. | Library validates; the UI shows real tiles |

Add a `status` column to `jobs.json` (`todo → drafted → picked → final → shipped`) so the run can be resumed and reviewed.

## 6. Review rubric (pass or fail per clip)

1. **Reads at thumbnail size.** At 200 px wide, can you tell which preset this is without its label?
2. **Changes one thing.** A lens clip doesn't move, a move clip doesn't change the grade, and an edit clip keeps the same content and timing as the base.
3. **Same subject.** It's the same woman, coat and hall as the base still.
4. **No defects.** No warped hands or faces, morphing columns, on-screen text or watermarks.
5. **Loops cleanly** after trimming.

## 7. Budget

The workspace has **662 credits on a Plus plan**. The catalog doesn't list a price per job, so the pilot measures it: `pilot credits ÷ 16 = cost per draft`.

Total ≈ (126 × 2 drafts) + 126 finals + edits, billed by the base clip's duration, plus 4 base attempts. Decide after the pilot whether 2 variants per preset fits the budget, or whether to use 1 variant and re-roll only the failures.

## 8. Known risks

| Risk | Mitigation |
|---|---|
| Video models often under-play focal length and aperture changes, so 10mm and 85mm look alike | Pilot this first. Fallback: render the 8 focal and 5 aperture stills with an image model and animate them with anchored jobs. |
| A `video_edit` changes the content, not just the look | Rubric check 2. Compare a frame against the base; for grades, re-roll with a stricter edit prompt. |
| The character drifts between generations | Pass the base still as an `image_reference` on generate jobs as well as on anchored ones. |
| Krea likeness | Use only our original scene and none of Krea's assets or wording. The plan doesn't reuse their warehouse setup. |

## 9. Decisions needed

- **Where generation runs.** The Higgsfield connector in this session can browse models but **cannot generate**. Jobs have to run through your own Seedance / Higgsfield API access, or be submitted by hand in the Higgsfield UI using the prompts in `jobs.json`.
- **Cast and location.** The described scene is a proposal; adjust `SCENES` in `scripts/preview-jobs.ts` to fit your brand.
- **Model.** `seedance_2_5` is suggested because it supports edit, anchoring and drafts in one model. Swap `MODEL` in the script if your production default is different, and preview with the model users will actually generate with.
