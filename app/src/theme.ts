import { useCallback, useEffect, useState } from "react";

export type ThemePref = "system" | "light" | "dark";

export const THEME_KEY = "qtfy-theme";

function isPref(v: unknown): v is ThemePref {
  return v === "system" || v === "light" || v === "dark";
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readPref(storage?: Storage | null): ThemePref {
  try {
    const s = storage === undefined ? safeLocalStorage() : storage;
    if (!s) return "system";
    const v = s.getItem(THEME_KEY);
    return isPref(v) ? v : "system";
  } catch {
    return "system";
  }
}

export function applyPref(pref: ThemePref, root: HTMLElement = document.documentElement): void {
  if (pref === "system") root.removeAttribute("data-theme");
  else root.dataset.theme = pref;
}

function writePref(pref: ThemePref, storage: Storage | null): void {
  try {
    if (!storage) return;
    if (pref === "system") storage.removeItem(THEME_KEY);
    else storage.setItem(THEME_KEY, pref);
  } catch {
    // storage unavailable (private mode, quota, disabled) — preference stays in memory only
  }
}

export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPrefState] = useState<ThemePref>(() => readPref(safeLocalStorage()));

  useEffect(() => {
    if (typeof document !== "undefined") applyPref(pref);
  }, [pref]);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    writePref(p, safeLocalStorage());
  }, []);

  return [pref, setPref];
}
