import raw from "./data/library.json";
import { indexLibrary, validateLibrary } from "./library";
import type { Library } from "./types";

export * from "./types";
export * from "./library";
export * from "./compiler";
export * from "./custom";

/** Load library data from an untrusted source (JSON file, API, CMS). Throws if invalid. */
export function loadLibrary(data: unknown): Library {
  const library = data as Library;
  const errors = validateLibrary(library);
  if (errors.length) throw new Error(`Invalid preset library:\n- ${errors.join("\n- ")}`);
  return library;
}

/** The bundled default library. In production this would come from an API. */
export const defaultLibrary = loadLibrary(raw);
export const defaultIndex = indexLibrary(defaultLibrary);
