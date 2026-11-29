import { describe, expect, it } from "vitest";
import type { Cell, LeagueCell, MapMeta } from "./data";
import { type LabelItem, LABEL_H, labelBox, labelWidth, placeLabels, summarise } from "./MapBoard";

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

describe("placeLabels", () => {
  const overlap = (a: ReturnType<typeof labelBox>, b: ReturnType<typeof labelBox>) =>
    a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const square = (it: LabelItem) => ({ x0: it.u - it.r, y0: it.v - it.r, x1: it.u + it.r, y1: it.v + it.r });

  it("places a lone label above its circle", () => {
    const out = placeLabels([{ zone: "A Site", u: 0.5, v: 0.5, r: 0.03, priority: 0.03 }]);
    const p = out.get("A Site")!;
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y + LABEL_H / 2).toBeCloseTo(0.5 - 0.03 - 0.006);
  });

  it("two items at the same point: the lower-priority label moves or hides, never overlapping", () => {
    const items: LabelItem[] = [
      { zone: "A Hut", u: 0.5, v: 0.5, r: 0.02, priority: 0.02 },
      { zone: "A Site", u: 0.5, v: 0.5, r: 0.04, priority: 0.04 },
    ];
    const out = placeLabels(items);
    const hi = out.get("A Site")!;
    expect(hi.x).toBeCloseTo(0.5);
    expect(hi.y).toBeLessThan(0.5);                // the bigger circle keeps the preferred spot (above)
    const lo = out.get("A Hut");
    if (lo) {
      const b = labelBox("A Hut", lo);
      expect(overlap(b, labelBox("A Site", hi))).toBe(false);
      expect(overlap(b, square(items[1]))).toBe(false);
    }
  });

  it("moves a label that would leave the square", () => {
    const out = placeLabels([{ zone: "Top", u: 0.5, v: 0.02, r: 0.015, priority: 1 }]);
    const p = out.get("Top")!;
    expect(p.y).toBeGreaterThan(0.02);              // below instead of above
    const b = labelBox("Top", p);
    expect(b.y0).toBeGreaterThanOrEqual(0);
    // a long label against the left edge would spill out above/below, so it goes to the right
    const left = placeLabels([{ zone: "C Waterfall", u: 0.05, v: 0.5, r: 0.01, priority: 1 }]).get("C Waterfall")!;
    const lb = labelBox("C Waterfall", left);
    expect(left.x).toBeGreaterThan(0.05);
    expect(left.y).toBeCloseTo(0.5);
    expect(lb.x0).toBeGreaterThanOrEqual(0);
    expect(lb.x1).toBeLessThanOrEqual(1);
    // and with no room on any side it is hidden rather than drawn outside
    expect(placeLabels([{ zone: "C Waterfall", u: 0.05, v: 0.01, r: 0.01, priority: 1 }]).get("C Waterfall")).toBeNull();
  });

  it("does not place a label over another circle's bounding square", () => {
    const items: LabelItem[] = [
      { zone: "C Waterfall", u: 0.5, v: 0.5, r: 0.015, priority: 0.015 },
      { zone: "Bubble", u: 0.5, v: 0.44, r: 0.03, priority: 0.01 },  // sits right where the label would go
    ];
    const out = placeLabels(items);
    const p = out.get("C Waterfall")!;
    expect(p.y).toBeGreaterThan(0.5);               // pushed below
    expect(overlap(labelBox("C Waterfall", p), square(items[1]))).toBe(false);
  });

  it("hides a label when no side fits", () => {
    const w = labelWidth("Boxed");
    const c = { zone: "Boxed", u: 0.5, v: 0.5, r: 0.01, priority: 0 };
    const blockers: LabelItem[] = [
      { zone: "N", u: 0.5, v: 0.47, r: 0.012, priority: 1 },
      { zone: "S", u: 0.5, v: 0.53, r: 0.012, priority: 1 },
      { zone: "E", u: 0.5 + w / 2 + 0.02, v: 0.5, r: 0.012, priority: 1 },
      { zone: "W", u: 0.5 - w / 2 - 0.02, v: 0.5, r: 0.012, priority: 1 },
    ];
    expect(placeLabels([c, ...blockers]).get("Boxed")).toBeNull();
  });

  it("never overlaps placed labels and is deterministic for the same input order", () => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const items: LabelItem[] = Array.from({ length: 30 }, (_, i) => {
      const r = 0.012 + 0.03 * rnd();
      return { zone: `Zone ${i}`, u: rnd(), v: rnd(), r, priority: r };
    });
    const a = placeLabels(items), b = placeLabels(items.map((it) => ({ ...it })));
    expect([...a.entries()]).toEqual([...b.entries()]);
    const boxes = [...a.entries()].filter(([, p]) => p).map(([z, p]) => labelBox(z, p!));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j])).toBe(false);
      expect(boxes[i].x0).toBeGreaterThanOrEqual(0);
      expect(boxes[i].x1).toBeLessThanOrEqual(1);
    }
  });
});
