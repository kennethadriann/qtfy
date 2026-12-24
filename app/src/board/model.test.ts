import { describe, expect, it } from "vitest";
import type { Cell, Insight, LeagueCell, MapMeta } from "../data";
import { claimConfidence, worth } from "../data";
import {
  MAX_REST, type Pos, buildItems, itemKey, layoutGroups, needsLeader, paintSites, quietLabels,
  stripColumns, toneOf, zonePositions,
} from "./model";

function cell(p: Partial<Cell> & Pick<Cell, "ability" | "zone">): Cell {
  return {
    agent: "omen", rounds_played: 40, rounds_with_cast: 20, casts: 20, median_cast_s: 30,
    usage_rate: 0.5, league_usage_rate: 0.3, setup_share: 0, forecast: 0.4, agent_recent: true, usage_z: 2,
    impact: null, impact_ci_lo: null, impact_ci_hi: null,
    win_rate_with: null, win_rate_without: null,
    usage_confidence: "solid", usage_edge_confidence: "solid", impact_confidence: "maybe",
    ...p,
  };
}
function lg(p: Partial<LeagueCell> & Pick<LeagueCell, "ability" | "zone">): LeagueCell {
  return {
    agent: "omen", league_impact: null, league_impact_se: null,
    league_rounds_with_cast: 300, league_usage_rate: 0.3, league_impact_confidence: "solid", ...p,
  };
}
function insight(ability: string, zone: string, confidence: Insight["confidence"], action = "Do this"): Insight {
  return {
    habit: "", matters: "", action, frequency: "", worth: worth(null, null), confidence,
    map: "test", side: "attacker", ability, agent: "omen", zone,
    evidence: {
      rounds_with_cast: 0, rounds_played: 0, casts: 0, usage_rate: 0, league_usage_rate: 0, usage_z: 0,
      league_impact: null, league_impact_ci: null, league_rounds_with_cast: 0, median_cast_s: null, movement: false,
    },
  };
}

const pos: Pos = new Map([
  ["A Main", [0.2, 0.2]], ["B Long", [0.8, 0.8]], ["Mid Top", [0.5, 0.5]],
  ["A Site", [0.25, 0.25]], ["B Site", [0.75, 0.75]], ["Attacker Spawn", [0.5, 0.95]],
]);

describe("zonePositions", () => {
  it("keys callouts by zone label in minimap space", () => {
    const meta: MapMeta = {
      slug: "t", name: "T", xMultiplier: 1, yMultiplier: 1, xScalarToAdd: 0, yScalarToAdd: 0,
      callouts: [{ super: "A", region: "Main", x: 0.1, y: 0.3 }, { super: "Attacker Side", region: "Spawn", x: 0, y: 0 }],
    };
    const p = zonePositions(meta);
    expect(p.get("A Main")).toEqual([0.3, 0.1]);
    expect(p.has("Attacker Spawn")).toBe(true);
  });
});

describe("toneOf (viewer side)", () => {
  const helps = worth(0.04, 0.005), hurts = worth(-0.04, 0.005);
  it("what helps an opponent is them, what helps the viewer is you", () => {
    expect(toneOf(helps, "them")).toBe("them");
    expect(toneOf(hurts, "them")).toBe("you");
    expect(toneOf(helps, "self")).toBe("you");
    expect(toneOf(hurts, "self")).toBe("them");
  });
  it("no effect or unknown is neutral", () => {
    expect(toneOf(worth(0.001, 0.01), "them")).toBe("none");
    expect(toneOf(worth(null, null), "self")).toBe("none");
  });
});

describe("buildItems", () => {
  const cells = [
    cell({ ability: "smoke", zone: "A Main", usage_z: 1.0, rounds_with_cast: 5 }),   // insight, below thresholds: still kept
    cell({ ability: "flash", zone: "B Long", usage_z: 3 }),
    cell({ ability: "wall", zone: "Mid Top", usage_z: 2.5, agent: "viper" }),
    cell({ ability: "dart", zone: "Mid Top", usage_z: 1.2 }),                         // below z threshold
    cell({ ability: "orb", zone: "B Long", usage_z: 4, rounds_with_cast: 7 }),         // below rounds threshold
    cell({ ability: "flash", zone: "Attacker Spawn", usage_z: 9 }),                    // spawn: never plotted
    cell({ ability: "flash", zone: "ALL", usage_z: 9 }),                               // rollup
    cell({ ability: "flash", zone: "Nowhere", usage_z: 9 }),                           // no callout position
  ];
  const league = [
    lg({ ability: "flash", zone: "B Long", league_impact: 0.04, league_impact_se: 0.005, league_impact_confidence: "maybe" }),
  ];
  const insights = [insight("smoke", "A Main", "too_few", "Watch A"), insight("ghost", "A Main", "solid")];

  it("puts insight cards first with their own confidence and action, then other habits by usage z", () => {
    const items = buildItems(cells, insights, league, pos);
    expect(items.map((i) => i.key)).toEqual(["smoke|A Main", "flash|B Long", "wall|Mid Top"]);
    expect(items[0]).toMatchObject({ top: true, conf: "too_few", action: "Watch A" });
    expect(items.slice(1).every((i) => !i.top && i.action === null)).toBe(true);
  });

  it("uses worth() and claimConfidence() from data.ts for other habits", () => {
    const flash = buildItems(cells, insights, league, pos).find((i) => i.key === "flash|B Long")!;
    expect(flash.w).toEqual(worth(0.04, 0.005));
    expect(flash.conf).toBe(claimConfidence("solid", flash.w, "maybe", 300));
    const wall = buildItems(cells, insights, league, pos).find((i) => i.key === "wall|Mid Top")!;
    expect(wall.w.effect).toBe("unknown");
    expect(wall.conf).toBe("too_few");
  });

  it("applies agent and ability filters to every item", () => {
    expect(buildItems(cells, insights, league, pos, { agent: "viper" }).map((i) => i.key)).toEqual(["wall|Mid Top"]);
    expect(buildItems(cells, insights, league, pos, { ability: "flash" }).map((i) => i.key)).toEqual(["flash|B Long"]);
  });

  it("caps the non-insight habits", () => {
    const many = Array.from({ length: 20 }, (_, k) => cell({ ability: `a${k}`, zone: "Mid Top", usage_z: 2 + k }));
    const items = buildItems(many, [], [], pos);
    expect(items).toHaveLength(MAX_REST);
    expect(items[0].cell.ability).toBe("a19");
  });

  it("never shows habits of agents not fielded lately, insight cards included", () => {
    const stale = [
      cell({ ability: "smoke", zone: "A Main", agent_recent: false }),
      cell({ ability: "flash", zone: "B Long", usage_z: 3, agent_recent: false }),
      cell({ ability: "wall", zone: "Mid Top", usage_z: 2.5 }),
    ];
    expect(buildItems(stale, insights, league, pos).map((i) => i.key)).toEqual(["wall|Mid Top"]);
  });

  it("returns nothing for an empty side", () => {
    expect(buildItems([], [], [], pos)).toEqual([]);
  });
});

describe("layoutGroups", () => {
  const W = 600;
  const items = [
    { cell: cell({ ability: "a", zone: "A Main" }) },
    { cell: cell({ ability: "b", zone: "A Main" }) },
    { cell: cell({ ability: "c", zone: "A Site" }) },
    { cell: cell({ ability: "d", zone: "B Long" }) },
  ];
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    (a.w + b.w) / 2 - Math.abs(a.x - b.x) > 0.01 && (a.h + b.h) / 2 - Math.abs(a.y - b.y) > 0.01;

  it("groups items by zone and anchors each group at its callout", () => {
    const g = layoutGroups(items, pos, 0, W);
    expect(g.map((b) => [b.zone, b.items])).toEqual([["A Main", [0, 1]], ["A Site", [2]], ["B Long", [3]]]);
    const b = g.find((x) => x.zone === "B Long")!;
    expect([b.ax, b.ay]).toEqual([480, 480]);
  });

  it("pushes overlapping groups apart and keeps them on the map", () => {
    const g = layoutGroups(items, pos, 0, W);
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) expect(overlap(g[i], g[j])).toBe(false);
    for (const b of g) {
      expect(b.x - b.w / 2).toBeGreaterThanOrEqual(-0.01);
      expect(b.x + b.w / 2).toBeLessThanOrEqual(W + 0.01);
    }
  });

  it("makes the selected group larger and draws leaders only for displaced groups", () => {
    const g0 = layoutGroups(items, pos, 0, W), g3 = layoutGroups(items, pos, 3, W);
    const h = (g: typeof g0, z: string) => g.find((b) => b.zone === z)!.h;
    expect(h(g0, "A Main")).toBeGreaterThan(h(g3, "A Main"));
    const lone = layoutGroups([items[3]], pos, 0, W);
    expect(needsLeader(lone[0], lone)).toBe(false);
  });

  it("uses smaller tiles on narrow maps", () => {
    expect(layoutGroups([items[3]], pos, -1, 300)[0].h).toBeLessThan(layoutGroups([items[3]], pos, -1, 600)[0].h);
  });
});

describe("quietLabels", () => {
  it("labels unused, non-site zones that fit and do not collide", () => {
    const groups = layoutGroups([{ cell: cell({ ability: "a", zone: "A Main" }) }], pos, -1, 600);
    const names = quietLabels(pos, groups, 600).map((q) => q.name);
    expect(names).toContain("Mid Top");
    expect(names).toContain("B Long");
    expect(names).not.toContain("A Main");
    expect(names.some((n) => / Site$/.test(n))).toBe(false);
  });
});

describe("paintSites", () => {
  it("keeps yellow pixels, clears the rest and letters each site at its centroid", () => {
    const n = 4, p = new Uint8ClampedArray(n * n * 4);
    const set = (x: number, y: number, rgba: number[]) => p.set(rgba, (y * n + x) * 4);
    set(0, 0, [250, 200, 40, 255]); set(1, 0, [250, 200, 40, 255]);   // yellow near A
    set(3, 3, [250, 200, 40, 255]);                                    // yellow near B
    set(2, 2, [40, 40, 200, 255]);                                     // blue: cleared
    const letters = paintSites(p, n, pos);
    expect(letters.find((l) => l.letter === "A")).toEqual({ letter: "A", u: 0.125, v: 0 });
    expect(letters.find((l) => l.letter === "B")).toEqual({ letter: "B", u: 0.75, v: 0.75 });
    expect(p[(2 * n + 2) * 4 + 3]).toBe(0);
    expect(p[3]).toBe(235);
  });
  it("copes with a map that has no site callouts", () => {
    const p = new Uint8ClampedArray([250, 200, 40, 255]);
    expect(paintSites(p, 1, new Map())).toEqual([]);
  });
});

describe("misc", () => {
  it("itemKey and strip columns", () => {
    expect(itemKey({ ability: "smoke", zone: "A Main" })).toBe("smoke|A Main");
    expect(stripColumns(30)).toBe(15);
    expect(stripColumns(61)).toBe(22);
  });
});
