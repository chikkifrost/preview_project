import { describe, expect, it } from "vitest";
import {
  applyBundle,
  compileKeyframe,
  compilePrompt,
  KEYFRAME_MOTION_LEAD,
  keyframeRole,
  createLookBundle,
  createPalettePreset,
  defaultIndex as index,
  defaultLibrary,
  describeColor,
  intensityBand,
  isBundleApplied,
  moveToken,
  normalizeSelection,
  parseTokens,
  presetToken,
  searchPresets,
  setPreset,
  stripTokens,
  switchBundle,
  togglePreset,
  validateLibrary,
  validatePalette,
} from "./index";
import { indexLibrary } from "./library";

const tab = (id: string) => index.tabs.get(id)!;

describe("library data", () => {
  it("is structurally valid", () => {
    expect(validateLibrary(defaultLibrary)).toEqual([]);
  });

  it("covers the camera, scene and colour panels", () => {
    expect(defaultLibrary.sections.map((s) => s.id)).toEqual(["camera", "scene", "color"]);
    expect(index.byPresetId.size).toBeGreaterThan(100);
  });

  it("flags duplicate ids and unknown compile-order tabs", () => {
    const broken = structuredClone(defaultLibrary);
    broken.sections[0].groups[0].tabs[0].presets.push({ id: "focal_50mm", label: "dup", phrase: "x" });
    broken.compileOrder.push("nope");
    const errors = validateLibrary(broken);
    expect(errors).toContain('duplicate preset id "focal_50mm"');
    expect(errors).toContain('compileOrder names unknown tab "nope"');
  });
});

describe("selection", () => {
  it("replaces the value on single-select tabs", () => {
    let s = togglePreset({}, tab("lensFocal"), "focal_28mm");
    s = togglePreset(s, tab("lensFocal"), "focal_85mm");
    expect(s.lensFocal).toEqual(["focal_85mm"]);
  });

  it("accumulates on multi-select tabs and toggles off", () => {
    let s = togglePreset({}, tab("lookTexture"), "texture_grain");
    s = togglePreset(s, tab("lookTexture"), "texture_bloom");
    expect(s.lookTexture).toEqual(["texture_grain", "texture_bloom"]);
    s = togglePreset(s, tab("lookTexture"), "texture_grain");
    s = togglePreset(s, tab("lookTexture"), "texture_bloom");
    expect(s.lookTexture).toBeUndefined();
  });

  it("setPreset(null) clears a slider back to Auto", () => {
    const s = setPreset({ lensAperture: ["aperture_f2"] }, "lensAperture", null);
    expect(s).toEqual({});
  });

  it("normalizes untrusted selections", () => {
    const s = normalizeSelection(index, {
      lensFocal: ["focal_28mm", "focal_85mm"],
      lookTexture: ["texture_grain", "texture_grain", "bogus"],
      unknownTab: ["x"],
    });
    expect(s).toEqual({ lensFocal: ["focal_85mm"], lookTexture: ["texture_grain"] });
  });

  it("applies bundles in merge and replace modes", () => {
    const bundle = index.bundles.get("neo_noir")!;
    const start = { lookTexture: ["texture_grain"], lensFocal: ["focal_28mm"] };
    const merged = applyBundle(index, start, bundle, "merge");
    expect(merged.lookTexture).toEqual(["texture_grain", "texture_flare"]);
    expect(merged.lensFocal).toEqual(["focal_28mm"]);
    const replaced = applyBundle(index, start, bundle, "replace");
    expect(replaced.lensFocal).toBeUndefined();
    expect(replaced.colorGrade).toEqual(["grade_neon"]);
  });
});

describe("intensity", () => {
  const bands = defaultLibrary.intensityBands;
  it.each([
    [0, "Subtle"],
    [19, "Subtle"],
    [20, "Gentle"],
    [50, "Moderate"],
    [61, "Strong"],
    [100, "Extreme"],
    [250, "Extreme"],
    [-5, "Subtle"],
  ])("%i → %s", (v, label) => expect(intensityBand(bands, v).label).toBe(label));
});

describe("tokens", () => {
  it("round-trips preset and move tokens in order", () => {
    const text = `a cat ${moveToken("shot_orbit", 80)} on a roof ${presetToken("lensFocal", "focal_85mm")}`;
    expect(parseTokens(text)).toEqual([
      { kind: "move", presetId: "shot_orbit", intensity: 80, token: "[[m:shot_orbit:80]]" },
      { kind: "preset", tabId: "lensFocal", presetId: "focal_85mm", token: "[[p:lensFocal:focal_85mm]]" },
    ]);
    expect(stripTokens(text)).toBe("a cat on a roof");
  });
});

describe("compilePrompt", () => {
  it("returns the plain prompt when nothing is selected", () => {
    expect(compilePrompt(index, { prompt: "a fox in snow", selection: {} }).text).toBe("a fox in snow.");
  });

  it("appends selections in compile order regardless of selection order", () => {
    const r = compilePrompt(index, {
      prompt: "a fox in snow",
      selection: { colorGrade: ["grade_bw"], lensFocal: ["focal_85mm"], sceneStyle: ["style_epic"] },
    });
    expect(r.parts.map((p) => p.tabId)).toEqual(["sceneStyle", "lensFocal", "colorGrade"]);
    expect(r.text.startsWith("a fox in snow. The scene plays at epic scale")).toBe(true);
  });

  it("places shot size and camera angle before the lens, and keeps them for images", () => {
    const selection = { lensFocal: ["focal_50mm"], frameAngle: ["angle_low"], frameSize: ["size_close"], sceneStyle: ["style_epic"] };
    const r = compilePrompt(index, { prompt: "a fox in snow", selection, output: "image" });
    expect(r.parts.map((p) => p.tabId)).toEqual(["sceneStyle", "frameSize", "frameAngle", "lensFocal"]);
    expect(r.warnings).toEqual([]);
    expect(keyframeRole(tab("frameSize"))).toBe("still");
    expect(togglePreset({ frameSize: ["size_wide"] }, tab("frameSize"), "size_close").frameSize).toEqual(["size_close"]);
  });

  it("emits time of day and weather with the scene, before framing and light", () => {
    const selection = { lightSetup: ["light_practicals"], frameSize: ["size_wide"], envWeather: ["wx_fog"], envTime: ["tod_night"] };
    const r = compilePrompt(index, { prompt: "a fox in snow", selection });
    expect(r.parts.map((p) => p.tabId)).toEqual(["envTime", "envWeather", "frameSize", "lightSetup"]);
  });

  it("joins a second camera move to the first, and sends no reference for a custom palette", () => {
    const r = compilePrompt(index, { prompt: "x", selection: { moveShot: ["shot_handheld"], movePath: ["path_push_in"] } });
    expect(r.text.match(/Camera movement:/g)).toHaveLength(1);
    expect(r.text).toContain("At the same time, the camera moves straight forward");
    const lib = structuredClone(defaultLibrary);
    const grade = lib.sections.flatMap((s) => s.groups).flatMap((g) => g.tabs).find((t) => t.id === "colorGrade");
    if (!grade) throw new Error("colorGrade tab missing");
    grade.presets.push(createPalettePreset("Mine", ["#102030"], "palette_1"));
    const custom = compilePrompt(indexLibrary(lib), { prompt: "x", selection: { colorGrade: ["palette_1"] } });
    expect(custom.references).toEqual([]);
  });

  it("warns when presets in the prompt contradict each other", () => {
    const clash = compilePrompt(index, { prompt: "x", selection: { moveShot: ["shot_locked", "shot_orbit"], movePath: ["path_push_in", "path_pull_out"] } });
    expect(clash.warnings).toEqual([
      '"Locked Off" and "Orbit" work against each other; the model will likely follow only one.',
      '"Locked Off" and "Push In" work against each other; the model will likely follow only one.',
      '"Locked Off" and "Pull Out" work against each other; the model will likely follow only one.',
      '"Pull Out" and "Push In" work against each other; the model will likely follow only one.',
      '"Orbit" and "Push In" work against each other; the model will likely follow only one.',
      '"Orbit" and "Pull Out" work against each other; the model will likely follow only one.',
    ]);
    // Moves are dropped from an image prompt, so they cannot clash there.
    const still = compilePrompt(index, { prompt: "x", selection: { moveShot: ["shot_locked", "shot_orbit"] }, output: "image" });
    expect(still.warnings.some((w) => w.includes("work against"))).toBe(false);
    expect(compilePrompt(index, { prompt: "x", selection: { moveShot: ["shot_handheld"], movePath: ["path_push_in"] } }).warnings).toEqual([]);
  });

  it("adds intensity modifiers and constraints to camera moves", () => {
    const r = compilePrompt(index, {
      prompt: "a fox",
      selection: { moveShot: ["shot_orbit"] },
      intensities: { shot_orbit: 90 },
    });
    const text = r.parts[0].text;
    expect(text).toMatch(/^Camera movement: the camera travels in a smooth circle/);
    expect(text).toContain("taken to its limit");
    expect(text).toContain("(The subject stays the same size and centred");
  });

  it("adds no modifier at moderate intensity", () => {
    const r = compilePrompt(index, { prompt: "x", selection: { movePath: ["path_push_in"] } });
    expect(r.parts[0].text).toBe(
      "Camera movement: the camera moves straight forward toward the subject. (A dolly move, not a zoom; no turning.)",
    );
  });

  it("expands inline tokens in place and does not repeat them from the selection", () => {
    const r = compilePrompt(index, {
      prompt: `a fox ${moveToken("path_push_in", 10)} in snow`,
      selection: { movePath: ["path_push_in"], colorGrade: ["grade_bw"] },
    });
    expect(r.parts.map((p) => [p.presetId, p.source])).toEqual([
      ["path_push_in", "inline"],
      ["grade_bw", "selection"],
    ]);
    expect(r.text).toMatch(/^a fox Camera movement: .*kept to the faintest.* in snow\. Colour grade: black and white/);
  });

  it("removes unknown tokens with a warning", () => {
    const r = compilePrompt(index, { prompt: "a fox [[p:lensFocal:nope]]", selection: {} });
    expect(r.text).toBe("a fox.");
    expect(r.warnings).toHaveLength(1);
  });

  it("requests a model reference for colour grades", () => {
    const r = compilePrompt(index, { prompt: "x", selection: { colorGrade: ["grade_neon"] } });
    expect(r.references).toEqual([{ role: "style-reference", tabId: "colorGrade", presetId: "grade_neon", label: "Neon Night", image: undefined }]);
  });

  it("skips presets restricted to other models", () => {
    const lib = structuredClone(defaultLibrary);
    const focal = lib.sections.flatMap((s) => s.groups).flatMap((g) => g.tabs).find((t) => t.id === "lensFocal");
    if (!focal) throw new Error("lensFocal tab missing");
    focal.presets[0].models = ["model-a"];
    const idx = indexLibrary(lib);
    const r = compilePrompt(idx, { prompt: "x", selection: { lensFocal: ["focal_10mm"] }, model: "model-b" });
    expect(r.parts).toEqual([]);
    expect(r.warnings[0]).toContain("not available for model-b");
  });
});

describe("custom presets", () => {
  it("validates palettes", () => {
    expect(validatePalette("", [])).toEqual(["Palette name is required", "Add at least one colour"]);
    expect(validatePalette("x", ["#fff", "#FFFFFF"])).toContain("Palette colours must be unique");
    expect(validatePalette("x", ["red"])).toContain("Use six-digit hex colours like #1A2B3C");
    expect(validatePalette("x", Array.from({ length: 13 }, (_, i) => `#0000${(10 + i).toString(16)}`))).toContain(
      "Use at most 12 colours",
    );
  });

  it("builds a palette preset with readable colour names", () => {
    const p = createPalettePreset("Sunset", ["#ff7a00", "#1a1a40"], "palette_test");
    expect(p.swatches).toEqual(["#FF7A00", "#1A1A40"]);
    expect(p.phrase).toContain('custom palette "Sunset"');
    expect(p.phrase).toContain("#FF7A00 (orange) and #1A1A40 (dark blue)");
  });

  it("names colours roughly", () => {
    expect(describeColor("#FFFFFF")).toBe("white");
    expect(describeColor("#000000")).toBe("black");
    expect(describeColor("#2EC4B6")).toBe("teal");
  });

  it("saves the current selection as a look", () => {
    const sel = { lensFocal: ["focal_50mm"] };
    const look = createLookBundle("Mine", sel, "look_1");
    sel.lensFocal.push("mutated");
    expect(look.selection).toEqual({ lensFocal: ["focal_50mm"] });
    expect(() => createLookBundle("Empty", {})).toThrow();
    expect(() => createLookBundle("  ", sel)).toThrow("Look name is required");
    expect(() => createLookBundle("x".repeat(41), sel)).toThrow("40 characters");
    expect(() => createLookBundle("mine ", sel, "look_2", ["Mine"])).toThrow("already in use");
    expect(validatePalette("Neon Night", ["#fff"], ["neon night"])).toContain("That name is already in use");
  });

  it("switches looks instead of blending them, and keeps other picks", () => {
    const [indie, , , noir] = index.library.bundles;
    const mine = { sceneStyle: ["style_epic"] };
    const withIndie = switchBundle(index, mine, indie);
    expect(isBundleApplied(withIndie, indie)).toBe(true);
    const withNoir = switchBundle(index, withIndie, noir);
    expect(isBundleApplied(withNoir, noir)).toBe(true);
    expect(withNoir.lookCapture).toBeUndefined(); // Indie's 16mm film is gone
    expect(withNoir.sceneStyle).toContain("style_epic");
    expect(switchBundle(index, withNoir, noir).sceneStyle).toEqual(["style_epic"]); // same look again removes it
  });

  it("finds presets by label first", () => {
    expect(searchPresets(index, "noir")[0].preset.id).toMatch(/noir/);
    expect(searchPresets(index, "")).toEqual([]);
  });

  it("finds presets by words in their phrase, with no cap when asked", () => {
    expect(searchPresets(index, "emulsion").map((r) => r.preset.id)).toContain("texture_halation");
    expect(searchPresets(index, "a", Infinity).length).toBeGreaterThan(20);
  });
});


describe("image output", () => {
  const sel = {
    lensFocal: ["focal_85mm"],
    moveShot: ["shot_orbit"],
    scenePacing: ["pacing_brisk"],
    sceneBlocking: ["block_toward"],
    colorGrade: ["grade_neon"],
  };

  it("skips video-only presets with a warning and uses still wording", () => {
    const r = compilePrompt(index, { prompt: "A dancer", selection: sel, output: "image" });
    expect(r.output).toBe("image");
    expect(r.parts.map((p) => p.presetId)).toEqual(["block_toward", "focal_85mm", "grade_neon"]);
    expect(r.text).toContain("caught mid-stride");
    expect(r.text).not.toContain("Camera movement");
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[0]).toContain("only applies to video");
  });

  it("keeps video output unchanged", () => {
    const r = compilePrompt(index, { prompt: "A dancer", selection: sel });
    expect(r.parts).toHaveLength(5);
    expect(r.text).toContain("walks steadily toward the camera");
    expect(r.warnings).toEqual([]);
  });

  it("honours preset-level outputs inside an image-capable tab", () => {
    const r = compilePrompt(index, { prompt: "x", selection: { sceneBlocking: ["block_enter_exit"] }, output: "image" });
    expect(r.parts).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });

  it("drops inline video-only tokens for images", () => {
    const r = compilePrompt(index, { prompt: "A fox [[m:shot_orbit:80]] in snow", selection: {}, output: "image" });
    expect(r.text).toBe("A fox in snow.");
    expect(r.warnings).toHaveLength(1);
  });

  it("filters @-search by output", () => {
    expect(searchPresets(index, "orbit", 20, "image")).toEqual([]);
    expect(searchPresets(index, "orbit").length).toBeGreaterThan(0);
  });

  it("rejects bad output metadata", () => {
    const lib = structuredClone(defaultLibrary);
    const moves = lib.sections[0].groups.flatMap((g) => g.tabs).find((t) => t.id === "moveShot")!;
    moves.presets[0].stillPhrase = "A still.";
    moves.keyframe = "still";
    moves.presets[1].outputs = ["image"];
    const errors = validateLibrary(lib);
    expect(errors).toContain('preset "shot_locked" has a stillPhrase but cannot be used for images');
    expect(errors).toContain('tab "moveShot" is video-only, so its keyframe role must be "motion"');
    expect(errors).toContain('preset "shot_handheld" lists an output its tab "moveShot" does not support');
  });
});

describe("keyframe → video", () => {
  const sel = {
    sceneStyle: ["style_noir"],
    sceneBlocking: ["block_toward"],
    lensFocal: ["focal_50mm"],
    moveShot: ["shot_slow_push"],
    moveTime: ["time_slowmo"],
    lightSetup: ["light_noir"],
    colorGrade: ["grade_neon"],
  };
  const kf = compileKeyframe(index, { prompt: "A detective in a rainy alley", selection: sel, intensities: { shot_slow_push: 30 } });
  const ids = (r: typeof kf.still) => r.parts.map((p) => p.presetId);

  it("assigns tabs to roles", () => {
    expect(keyframeRole(tab("lensFocal"))).toBe("still");
    expect(keyframeRole(tab("moveShot"))).toBe("motion");
    expect(keyframeRole(tab("sceneBlocking"))).toBe("both");
    expect(keyframeRole(tab("sceneBlocking"), index.byPresetId.get("block_enter_exit")!.preset)).toBe("motion");
  });

  it("puts look, lens, light and colour in the still", () => {
    expect(kf.still.output).toBe("image");
    expect(ids(kf.still)).toEqual(["style_noir", "block_toward", "focal_50mm", "light_noir", "grade_neon"]);
    expect(kf.still.text).toContain("caught mid-stride");
    expect(kf.still.references.map((r) => r.role)).toEqual(["style-reference"]);
  });

  it("puts motion in the animation prompt, led by the start-frame instruction", () => {
    expect(kf.motion.output).toBe("video");
    expect(ids(kf.motion)).toEqual(["style_noir", "block_toward", "shot_slow_push", "time_slowmo"]);
    expect(kf.motion.text.startsWith(KEYFRAME_MOTION_LEAD)).toBe(true);
    expect(kf.motion.text).toContain("walks steadily toward the camera");
    expect(kf.motion.text).toContain("Camera movement:");
    expect(kf.motion.references).toEqual([{ role: "start-frame", label: "Keyframe still from step 1" }]);
  });

  it("does not warn about presets that belong to the other step", () => {
    expect(kf.still.warnings).toEqual([]);
    expect(kf.motion.warnings).toEqual([]);
  });

  it("uses the motion prompt for step 2 when given, and splits inline tokens silently", () => {
    const r = compileKeyframe(index, {
      prompt: "A detective [[p:colorGrade:grade_neon]] [[m:shot_orbit]]",
      motionPrompt: "He lights a cigarette",
      selection: {},
    });
    expect(r.still.text).toContain("neon night");
    expect(r.still.text).not.toContain("Camera movement");
    expect(r.motion.text).toContain("He lights a cigarette.");
    expect(r.motion.text).not.toContain("detective");
    expect([...r.still.warnings, ...r.motion.warnings]).toEqual([]);
  });
});

describe("structured prompts", () => {
  it("leads with one line per attached image, then the action, then preset sentences verbatim", () => {
    const r = compilePrompt(index, {
      prompt: "She stands in a pale-concrete atrium hall, looking just past the camera",
      selection: { frameSize: ["size_close"] },
      output: "image",
      userReferences: ["character"],
    });
    const close = tab("frameSize").presets.find((p) => p.id === "size_close")!.phrase;
    expect(r.text).toBe(
      `@Image 1 is the character: keep their face, hair and outfit exactly. She stands in a pale-concrete atrium hall, looking just past the camera. ${close}`,
    );
    expect(r.references).toEqual([{ role: "character", slot: 1, label: "@Image 1" }]);
  });

  it("numbers images in attach order and puts them before preview-frame references", () => {
    const r = compilePrompt(index, { prompt: "x", selection: { colorGrade: ["grade_neon"] }, userReferences: ["character", "location"] });
    expect(r.text.startsWith("@Image 1 is the character:")).toBe(true);
    expect(r.text).toContain("@Image 2 is the location:");
    expect(r.references.map((x) => x.role)).toEqual(["character", "location", "style-reference"]);
  });

  it("names the prop after the character and location", () => {
    const r = compilePrompt(index, { prompt: "x", selection: {}, userReferences: ["character", "location", "prop"] });
    expect(r.text).toContain("@Image 3 is the prop: keep its shape, colour and details exactly.");
    expect(r.references.map((x) => x.slot)).toEqual([1, 2, 3]);
  });

  it("adds reference lines to the keyframe still only", () => {
    const kf = compileKeyframe(index, { prompt: "she turns", selection: {}, userReferences: ["character"] });
    expect(kf.still.text.startsWith("@Image 1 is the character:")).toBe(true);
    expect(kf.motion.text).not.toContain("@Image");
  });

  it("puts light before film format and texture, and colour last", () => {
    const selection = { colorGrade: ["grade_bw"], lookTexture: ["texture_grain"], lightSetup: ["light_practicals"], frameSize: ["size_wide"] };
    const r = compilePrompt(index, { prompt: "x", selection, output: "image" });
    expect(r.parts.map((p) => p.tabId)).toEqual(["frameSize", "lightSetup", "lookTexture", "colorGrade"]);
  });
});
