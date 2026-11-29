import { describe, expect, it } from "vitest";
import type { Cell, LeagueCell, MapMeta } from "./data";
import { summarise } from "./MapBoard";

const meta: MapMeta = {
  slug: "test", name: "Test",
  xMultiplier: 1, yMultiplier: 1, xScalarToAdd: 0, yScalarToAdd: 0,
  callouts: [
    { super: "A", region: "Main", x: 1, y: 2 },
    { super: "B", region: "Long", x: 3, y: 4 },
    { super: "Attacker Side", region: "Spawn", x: 5, y: 6 },
  ],
};

function cell(p: Partial<Cell> & Pick<Cell, "ability" | "zone">): Cell {
  return {
    agent: "x", rounds_played: 10, rounds_with_cast: 5, casts: 5, median_cast_s: null,
    usage_rate: 0.5, league_usage_rate: 0.3, usage_z: 0,
    impact: null, impact_ci_lo: null, impact_ci_hi: null,
    win_rate_with: null, win_rate_without: null,
    usage_confidence: "solid", usage_edge_confidence: "solid", impact_confidence: "maybe",
    ...p,
  };
}

function lg(p: Partial<LeagueCell> & Pick<LeagueCell, "ability" | "zone">): LeagueCell {
  return {
    agent: "x", league_impact: null, league_impact_se: null,
    league_rounds_with_cast: 100, league_usage_rate: 0.3, league_impact_confidence: "solid",
    ...p,
  };
}

const cells: Cell[] = [
  cell({ ability: "smoke", zone: "A Main", usage_z: 0.5, usage_rate: 0.8 }),
  cell({ ability: "flash", zone: "A Main", usage_z: 2.1, usage_rate: 0.4 }),
  cell({ ability: "wall", zone: "Attacker Spawn", usage_z: -1, usage_rate: 0.2 }),
  // rollup rows must be ignored
  cell({ ability: "flash", zone: "ALL", usage_z: 9, usage_rate: 0.99 }),
];

const league: LeagueCell[] = [
  lg({ ability: "flash", zone: "A Main", league_impact: 0.02, league_impact_confidence: "maybe" }),
  lg({ ability: "smoke", zone: "A Main", league_impact: -0.05 }),
  lg({ ability: "flash", zone: "B Long", league_impact: 0.9 }),
];

describe("summarise", () => {
  const out = summarise(meta, cells, league);
  const byZone = new Map(out.map((z) => [z.zone, z]));

  it("returns one summary per non-spawn callout, in callout order, with mapped coords", () => {
    // spawn callouts are dropped: round-start casts from spawn are noise for scouting
    expect(out.map((z) => z.zone)).toEqual(["A Main", "B Long"]);
    expect(byZone.get("A Main")).toMatchObject({ u: 2, v: 1 });
    expect(byZone.has("ALL")).toBe(false);
  });

  it("picks the cell with the highest usage_z as top", () => {
    const a = byZone.get("A Main")!;
    expect(a.top?.ability).toBe("flash");
    expect(a.edge).toBe(2.1);
  });

  it("usage is the max usage_rate in the zone", () => {
    expect(byZone.get("A Main")!.usage).toBe(0.8);
    expect(byZone.has("Attacker Spawn")).toBe(false);
  });

  it("worth comes from the league row for (top.ability, zone)", () => {
    const a = byZone.get("A Main")!;
    expect(a.worth).toBe(0.02);
    expect(a.worthConf).toBe("maybe");
    expect(a.worthW.effect).toBe("unknown"); // fixture league row has no standard error
  });

  it("zones with no cells have top=null", () => {
    const b = byZone.get("B Long")!;
    expect(b.top).toBeNull();
    expect(b.usage).toBe(0);
    expect(b.edge).toBe(0);
    expect(b.worth).toBeNull();
    expect(b.worthConf).toBeNull();
  });

  it("ignores 'ALL' rollup cells", () => {
    expect(out.every((z) => z.top?.zone !== "ALL")).toBe(true);
    expect(Math.max(...out.map((z) => z.usage))).toBeLessThan(0.99);
  });
});
