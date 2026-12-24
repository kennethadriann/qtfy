import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { drill } from "../board/rounds";
import { EXAMPLE_BRIEFS, EXAMPLE_HABIT, EXAMPLE_LINE, EXAMPLE_ROUNDS, showExamples } from "./example";
import { ExampleTiles } from "./ExampleTiles";

describe("example data", () => {
  it("is labelled as made up wherever the tiles appear", () => {
    const html = renderToStaticMarkup(<ExampleTiles book={new Map()} who="them" />);
    expect(html).toContain(EXAMPLE_LINE.replace("'", "&#x27;"));
    expect(html).toContain("Every round they did it");
    expect(html).toContain("run together");
    expect(html).toContain("Rounds to watch");
  });
  it("names no real team", () => {
    const names = [...EXAMPLE_BRIEFS.flatMap((b) => [b.us, b.opponent]), ...EXAMPLE_ROUNDS.lotus.games.map((g) => g.opponent)];
    expect(names.every((n) => /^(Your team|Example team|Opponent [A-C])$/.test(n))).toBe(true);
  });
  it("shows right, wrong and not tested calls", () => {
    expect(new Set(EXAMPLE_BRIEFS[0].calls.map((c) => c.outcome))).toEqual(new Set(["right", "wrong", "not_tested"]));
  });
  it("follows the app's label rules: Sure needs 20 points over other teams, Fairly sure 10", () => {
    for (const c of EXAMPLE_BRIEFS[0].calls) expect(c.forecast - c.league, c.text).toBeGreaterThanOrEqual(c.confidence === "solid" ? 0.2 : 0.1);
  });
  it("matches every habit row to a round", () => {
    const d = drill(EXAMPLE_ROUNDS, EXAMPLE_HABIT.map, EXAMPLE_HABIT.side, EXAMPLE_HABIT);
    expect([d?.used, d?.fielded]).toEqual([15, 36]);
  });
  it("speaks to your own team in Self-scout", () => {
    const html = renderToStaticMarkup(<ExampleTiles book={new Map()} who="self" />);
    expect(html).toContain("Plays you run together");
    expect(html).not.toContain("Every round they did it");
  });
  it("never shows next to real data", () => {
    const none = { teamId: "1", data: null };
    expect(showExamples(null, none, "1")).toBe(true);
    expect(showExamples(null, { teamId: "1", data: {} }, "1")).toBe(false);   // real rounds, no watch file
    expect(showExamples({}, none, "1")).toBe(false);
    expect(showExamples(undefined, none, "1")).toBe(false);                   // still loading
    expect(showExamples(null, none, "2")).toBe(false);                        // rounds are for the last team
  });
});
