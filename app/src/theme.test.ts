import { describe, expect, it } from "vitest";
import { applyPref, readPref, THEME_KEY } from "./theme";

function fakeStorage(data: Record<string, string>): Storage {
  return {
    get length() { return Object.keys(data).length; },
    clear: () => { for (const k of Object.keys(data)) delete data[k]; },
    getItem: (k: string) => (k in data ? data[k] : null),
    key: (i: number) => Object.keys(data)[i] ?? null,
    removeItem: (k: string) => { delete data[k]; },
    setItem: (k: string, v: string) => { data[k] = v; },
  };
}

function fakeRoot() {
  const el = {
    dataset: {} as Record<string, string | undefined>,
    removeAttribute(name: string) {
      if (name === "data-theme") delete el.dataset.theme;
    },
  };
  return el;
}

describe("readPref", () => {
  it("returns stored valid values", () => {
    for (const v of ["system", "light", "dark"] as const) {
      expect(readPref(fakeStorage({ [THEME_KEY]: v }))).toBe(v);
    }
  });

  it("falls back to system for missing or invalid values", () => {
    expect(readPref(fakeStorage({}))).toBe("system");
    expect(readPref(fakeStorage({ [THEME_KEY]: "purple" }))).toBe("system");
    expect(readPref(fakeStorage({ [THEME_KEY]: "" }))).toBe("system");
  });

  it("falls back to system when getItem throws", () => {
    const s = fakeStorage({});
    s.getItem = () => { throw new Error("SecurityError"); };
    expect(readPref(s)).toBe("system");
  });

  it("falls back to system for null storage", () => {
    expect(readPref(null)).toBe("system");
  });
});

describe("applyPref", () => {
  it("sets data-theme for light and dark", () => {
    const root = fakeRoot();
    applyPref("dark", root as unknown as HTMLElement);
    expect(root.dataset.theme).toBe("dark");
    applyPref("light", root as unknown as HTMLElement);
    expect(root.dataset.theme).toBe("light");
  });

  it("removes data-theme for system", () => {
    const root = fakeRoot();
    root.dataset.theme = "dark";
    applyPref("system", root as unknown as HTMLElement);
    expect(root.dataset.theme).toBeUndefined();
  });
});
