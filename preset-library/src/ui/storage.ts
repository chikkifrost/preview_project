import { useEffect, useState } from "react";

export const STORAGE_PREFIX = "pl:";

type Guard<T> = (value: unknown) => value is T;

export const isString: Guard<string> = (v): v is string => typeof v === "string";
export const isRecord: Guard<Record<string, unknown>> = (v): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * localStorage-backed state for per-user conveniences. Fails soft.
 * `isValid` rejects values an older or newer build wrote in another shape, so a stale entry
 * falls back to `initial` instead of crashing the first render that reads it.
 */
export function useStoredState<T>(key: string, initial: T, isValid: Guard<T>): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return initial;
      const parsed: unknown = JSON.parse(raw);
      return isValid(parsed) ? parsed : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: keep in memory only */
    }
  }, [key, value]);
  return [value, setValue];
}

/** Forget everything this app saved in the browser (the error screen's last resort). */
export function clearStoredState(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(STORAGE_PREFIX)) localStorage.removeItem(key);
  } catch {
    /* storage unavailable: nothing to clear */
  }
}
