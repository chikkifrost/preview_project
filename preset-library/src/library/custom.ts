import type { Bundle, Preset, Selection } from "./types";

/** User-made presets: custom colour palettes and saved looks. */

export const PALETTE_LIMITS = { minColors: 1, maxColors: 12, maxName: 128 } as const;

export function normalizeHex(value: string): string | null {
  const v = value.trim().replace(/^#?/, "#");
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join("")}`.toUpperCase();
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : null;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** `existingNames`: labels already in use, so two tiles never carry the same name. */
export function validatePalette(name: string, colors: string[], existingNames: string[] = []): string[] {
  const errors: string[] = [];
  if (!name.trim()) errors.push("Palette name is required");
  if (existingNames.some((n) => sameName(n, name))) errors.push("That name is already in use");
  if (name.trim().length > PALETTE_LIMITS.maxName) errors.push(`Name must be ${PALETTE_LIMITS.maxName} characters or fewer`);
  if (colors.length < PALETTE_LIMITS.minColors) errors.push("Add at least one colour");
  if (colors.length > PALETTE_LIMITS.maxColors) errors.push(`Use at most ${PALETTE_LIMITS.maxColors} colours`);
  const normalized = colors.map(normalizeHex);
  if (normalized.some((c) => c === null)) errors.push("Use six-digit hex colours like #1A2B3C");
  if (new Set(normalized).size !== normalized.length) errors.push("Palette colours must be unique");
  return errors;
}

/** Build a colour-grade preset from a user palette. Throws if invalid. */
export function createPalettePreset(name: string, colors: string[], id = makeId("palette"), existingNames: string[] = []): Preset {
  const errors = validatePalette(name, colors, existingNames);
  if (errors.length) throw new Error(errors.join("; "));
  const hexes = colors.map((c) => normalizeHex(c)!);
  const described = hexes.map((h) => `${h} (${describeColor(h)})`);
  return {
    id,
    label: name.trim(),
    swatches: hexes,
    tags: ["custom"],
    phrase:
      `Colour grade: custom palette "${name.trim()}". Build the image's colour from ${list(described)}` +
      `, using the darkest tone for shadows, the lightest for highlights and the most saturated as accents. ` +
      `Keep colours outside this palette muted.`,
  };
}

export const LOOK_NAME_MAX = 40;

/** Returns the problem with a look name, or null when it is fine. */
export function validateLookName(name: string, existingNames: string[] = []): string | null {
  if (!name.trim()) return "Look name is required";
  if (name.trim().length > LOOK_NAME_MAX) return `Name must be ${LOOK_NAME_MAX} characters or fewer`;
  if (existingNames.some((n) => sameName(n, name))) return "That name is already in use";
  return null;
}

/** Throws if the name or selection is invalid; call it outside a state updater so the throw can be caught. */
export function createLookBundle(name: string, selection: Selection, id = makeId("look"), existingNames: string[] = []): Bundle {
  const problem = validateLookName(name, existingNames);
  if (problem) throw new Error(problem);
  if (!Object.keys(selection).length) throw new Error("Select at least one preset before saving a look");
  return { id, label: name.trim(), selection: structuredClone(selection), custom: true };
}

/** Rough human-readable name for a hex colour (helps text-only models). */
export function describeColor(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const lightness = l < 0.15 ? "near-black" : l < 0.35 ? "dark" : l > 0.88 ? "near-white" : l > 0.68 ? "light" : "";
  if (s < 0.12) return lightness === "near-black" ? "black" : lightness === "near-white" ? "white" : `${lightness || "mid"} grey`.trim();
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const hue =
    h < 15 ? "red" : h < 40 ? "orange" : h < 65 ? "yellow" : h < 160 ? "green" : h < 195 ? "teal" : h < 250 ? "blue" : h < 290 ? "violet" : h < 335 ? "magenta" : "red";
  const muted = s < 0.35 ? "muted " : "";
  return `${lightness ? `${lightness} ` : ""}${muted}${hue}`.trim();
}

function list(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}
