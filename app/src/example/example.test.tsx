import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { drill } from "../board/rounds";
import { EXAMPLE_BRIEFS, EXAMPLE_HABIT, EXAMPLE_LINE, EXAMPLE_ROUNDS } from "./example";
import { ExampleTiles } from "./ExampleTiles";

describe("example data", () => {
  it("is labelled as made up wherever the tiles appear", () => {
    const html = renderToStaticMarkup(<ExampleTiles book={new Map()} />);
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
});
