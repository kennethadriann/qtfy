import { describe, expect, it, vi } from "vitest";
import { FALLBACK_GRADIENT, artSlug, faceOf, initials, loadAgents, parseAgents } from "./agents";

const api = {
  data: [
    {
      displayName: "KAY/O", displayIcon: "kayo.png", backgroundGradientColors: ["ff5540ff", "1d2b3cff"],
      abilities: [{ displayName: "FRAG/ment", displayIcon: "frag.png" }, { displayName: "Passive", displayIcon: null }],
    },
    { displayName: "Omen", displayIcon: "omen.png", backgroundGradientColors: null, abilities: null },
  ],
};

describe("agents", () => {
  it("matches slugs regardless of punctuation and case", () => {
    expect(artSlug("KAY/O")).toBe("kayo");
    expect(artSlug("sky-smoke")).toBe(artSlug("Sky Smoke"));
  });

  it("parses portraits, gradients and ability icons", () => {
    const book = parseAgents(api);
    const f = faceOf(book, "kayo", "fragment");
    expect(f).toEqual({ portrait: "kayo.png", ability: "frag.png", gradient: "linear-gradient(160deg,#ff5540,#1d2b3c)", initials: "KO" });
    expect(faceOf(book, "omen", "dark-cover")).toMatchObject({ portrait: "omen.png", ability: null, gradient: FALLBACK_GRADIENT });
  });

  it("falls back to initials for unknown agents or a bad payload", () => {
    expect(parseAgents(null).size).toBe(0);
    expect(parseAgents({ status: 500 }).size).toBe(0);
    expect(faceOf(new Map(), "brimstone", "sky-smoke")).toEqual({ portrait: null, ability: null, gradient: FALLBACK_GRADIENT, initials: "BR" });
    expect(initials("kayo")).toBe("KO");
  });

  it("resolves to an empty book when the request fails, so the board still works", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
    const book = await loadAgents(fetcher as unknown as typeof fetch);
    expect(book.size).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
