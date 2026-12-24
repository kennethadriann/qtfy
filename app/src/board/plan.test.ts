import { describe, expect, it } from "vitest";
import type { TrapArea, Watch, WatchRound } from "../data";
import { openOn,
  PER_GROUP, STALE_NOTE, TRAP_FOOTNOTE, aliveText, boardLayout, droppedText, agentShare, lightestNote, lineupText, seasonText,
  ownTeamName, plantText, roundClock, roundTitle, trapCount, trapRows, watchFor,
} from "./plan";

const trap = (area: string, rate: number, league_rate: number, rounds = 54): TrapArea =>
  ({ area, games: 5, rounds, rounds_with_trap: Math.round(rate * rounds), rate, league_rate });

function wr(p: Partial<WatchRound>): WatchRound {
  return {
    opponent: "Example Team", played: "2025-03-03", round: 9, score: [4, 4], clock: "0:30", into_map: "20:15",
    before: 0.5, after: 0.7, alive: [1, 1, 1, 0], swing: 0.2, won: true, ...p,
  };
}

describe("boardLayout", () => {
  const none = { scans: false, stacks: false, combos: false };
  /** True when the spans fill whole rows of 12, with no row running over. */
  const fullRows = (rows: { span: number }[]) => {
    let open = 0;
    for (const r of rows) {
      open += r.span;
      if (open > 12) return false;
      if (open === 12) open = 0;
    }
    return open === 0;
  };
  it("puts traps beside the map and pairs the league chart with the line-up", () => {
    const l = boardLayout({ trap: true, lineup: true, compare: true, ...none, rounds: false, watch: true });
    expect(l.side).toBe("trap");
    expect(l.rows).toEqual([{ tile: "compare", span: 8 }, { tile: "lineup", span: 4 }, { tile: "watch", span: 12 }]);
  });
  it("puts the rounds after the compare and line-up row, before rounds to watch", () => {
    expect(boardLayout({ trap: true, lineup: true, compare: true, ...none, rounds: true, watch: true }).rows).toEqual([
      { tile: "compare", span: 8 }, { tile: "lineup", span: 4 }, { tile: "rounds", span: 12 }, { tile: "watch", span: 12 }]);
    expect(boardLayout({ trap: false, lineup: false, compare: false, ...none, rounds: true, watch: false }).rows)
      .toEqual([{ tile: "rounds", span: 12 }]);
  });
  it("puts stacks and then combos after the compare and line-up row, before rounds", () => {
    expect(boardLayout({ trap: true, lineup: true, compare: true, scans: false, stacks: true, combos: true, rounds: true, watch: true }).rows).toEqual([
      { tile: "compare", span: 8 }, { tile: "lineup", span: 4 }, { tile: "stacks", span: 12 }, { tile: "combos", span: 12 },
      { tile: "rounds", span: 12 }, { tile: "watch", span: 12 }]);
  });
  it("puts scans at full width right after the compare and line-up row, before stacks", () => {
    expect(boardLayout({ trap: true, lineup: true, compare: true, scans: true, stacks: true, combos: true, rounds: true, watch: true }).rows).toEqual([
      { tile: "compare", span: 8 }, { tile: "lineup", span: 4 }, { tile: "scans", span: 12 }, { tile: "stacks", span: 12 },
      { tile: "combos", span: 12 }, { tile: "rounds", span: 12 }, { tile: "watch", span: 12 }]);
    expect(boardLayout({ trap: false, lineup: true, compare: true, scans: true, stacks: false, combos: false, rounds: false, watch: false }))
      .toEqual({ side: "lineup", rows: [{ tile: "compare", span: 12 }, { tile: "scans", span: 12 }] });
    expect(boardLayout({ trap: false, lineup: false, compare: false, scans: true, stacks: false, combos: false, rounds: false, watch: false }).rows)
      .toEqual([{ tile: "scans", span: 12 }]);
  });
  it("gives stacks or combos the full width when only one is there", () => {
    expect(boardLayout({ trap: true, lineup: false, compare: true, scans: false, stacks: true, combos: false, rounds: true, watch: false }).rows)
      .toEqual([{ tile: "compare", span: 12 }, { tile: "stacks", span: 12 }, { tile: "rounds", span: 12 }]);
    expect(boardLayout({ trap: false, lineup: false, compare: false, scans: false, stacks: false, combos: true, rounds: false, watch: true }).rows)
      .toEqual([{ tile: "combos", span: 12 }, { tile: "watch", span: 12 }]);
  });
  it("leaves no gaps with any mix of tiles", () => {
    const tf = [true, false];
    const all = ["trap", "lineup", "compare", "scans", "stacks", "combos", "rounds", "watch"] as const;
    for (let mask = 0; mask < 1 << all.length; mask++) {
      const has = Object.fromEntries(all.map((t, i) => [t, tf[(mask >> i) & 1]])) as Record<(typeof all)[number], boolean>;
      const l = boardLayout(has);
      expect(fullRows(l.rows)).toBe(true);
      const shown = [l.side, ...l.rows.map((r) => r.tile)].filter(Boolean);
      expect(shown.sort()).toEqual(all.filter((t) => has[t]).sort());
    }
  });
  it("moves the line-up beside the map without traps, and leaves it empty with neither", () => {
    expect(boardLayout({ trap: false, lineup: true, compare: true, ...none, rounds: false, watch: false }))
      .toEqual({ side: "lineup", rows: [{ tile: "compare", span: 12 }] });
    expect(boardLayout({ trap: false, lineup: false, compare: true, ...none, rounds: false, watch: false }).side).toBeNull();
  });
});

describe("trap map", () => {
  const traps = [trap("B", 0.3, 0.5), trap("A", 0.78, 0.6)];
  it("sorts sites, marks the lightest and adds our plants", () => {
    const rows = trapRows(traps, [{ area: "A", plants: 9 }]);
    expect(rows.map((r) => [r.area, r.lightest, r.plants])).toEqual([["A", false, 9], ["B", true, 0]]);
    expect(trapRows(traps).every((r) => r.plants === null)).toBe(true);
  });
  it("says whether every team leaves that site lighter", () => {
    expect(lightestNote(traps, "Fnatic", "them")).toBe("Every team leaves B lighter on this map.");
    const own = [trap("A", 0.2, 0.5), trap("B", 0.6, 0.3)];
    expect(lightestNote(own, "Fnatic", "them")).toBe("Fnatic leaves A lighter than other teams do.");
    expect(lightestNote(own, "Cloud9", "self")).toBe("You leave A lighter than other teams do.");
    expect(lightestNote([], "Fnatic", "them")).toBeNull();
  });
  it("words counts and plants", () => {
    expect(trapCount({ games: 5, rounds: 54, rounds_with_trap: 42 })).toBe("42 of 54 defense rounds, last 5 games");
    expect(plantText(9)).toBe("We planted here 9 times");
    expect(plantText(1)).toBe("We planted here once");
    expect(plantText(0)).toBe("We never planted here");
    expect(TRAP_FOOTNOTE).toBe("Going away from the trapped site won slightly more often. A lean, not proof.");
  });
  it("picks our team by circuit", () => {
    expect(ownTeamName("VCT")).toBe("Cloud9");
    expect(ownTeamName("Game Changers")).toBe("Cloud9 GC");
  });
});

describe("line-up", () => {
  it("words how settled the line-up is, the season and dropped agents", () => {
    expect(lineupText({ settled: true, recent_games: 3 })).toBe("Same five in the last 3 games");
    expect(lineupText({ settled: false, recent_games: 3 })).toBe("Changed within the last 3 games");
    expect(seasonText({ season: 2025 })).toBe("Data up to the 2025 season");
    expect(agentShare(2, { recent_games: 3 })).toBe("2 of 3");
    expect(agentShare(3, { recent_games: 3 })).toBeNull();
    expect(droppedText([], "them")).toBeNull();
    expect(droppedText(["astra", "kayo"], "them")).toBe("Not seen lately: Astra, KAY/O. Ignore older notes about them.");
    expect(droppedText(["astra"], "self")).toBe("You have not played these lately: Astra. Ignore older notes about them.");
    expect(STALE_NOTE).not.toBe("");
  });
});

describe("rounds to watch", () => {
  const rounds = [
    wr({ round: 1 }), wr({ round: 2, won: false }), wr({ round: 3 }), wr({ round: 4 }), wr({ round: 5 }), wr({ round: 6, won: false }),
  ];
  const watch: Watch = { t1: { haven: { defender: { habit: "Killjoy Alarmbot from A Site", rounds } } } };
  it("splits by outcome, up to 3 per group, only for the team, map and side", () => {
    const p = watchFor(watch, "t1", "haven", "defender")!;
    expect(p.habit).toBe("Killjoy Alarmbot from A Site");
    expect(p.worked.map((r) => r.round)).toEqual([1, 3, 4]);
    expect(p.beaten.map((r) => r.round)).toEqual([2, 6]);
    expect(p.worked).toHaveLength(PER_GROUP);
    expect(watchFor(watch, "t1", "haven", "attacker")).toBeNull();
    expect(watchFor(watch, "t2", "haven", "defender")).toBeNull();
    expect(watchFor(null, "t1", "haven", "defender")).toBeNull();
    expect(watchFor({ t1: { haven: { defender: { habit: "x", rounds: [] } } } }, "t1", "haven", "defender")).toBeNull();
  });
  it("words each round", () => {
    const r = wr({ alive: [1, 1, 1, 0] });
    expect(roundTitle(r)).toBe("vs Example Team, 3 Mar 2025, round 9 at 4-4");
    expect(roundClock(r)).toBe("0:30 into the round, about 20:15 into the map");
    expect(aliveText(wr({ alive: [0, 2, 0, 2] }))).toBe("Players alive: 0v2");
    expect(aliveText(r)).toBe("Players alive went from 1v1 to 1v0");
  });
});

describe("openOn", () => {
  const m = (map: string, rounds: number, attacker: number, defender: number) =>
    ({ map, rounds, attack_rounds: 0, defense_rounds: 0, win_rate: 0.5, headlines: { attacker, defender } });
  const maps = [m("lotus", 100, 2, 0), m("haven", 200, 0, 3), m("split", 300, 0, 0)];
  it("keeps the view when it has habits", () => expect(openOn(maps, "haven", "defender")).toEqual({ map: "haven", side: "defender" }));
  it("tries the other side of the same map first", () => expect(openOn(maps, "lotus", "defender")).toEqual({ map: "lotus", side: "attacker" }));
  it("then the most played map with habits", () => expect(openOn(maps, "split", "attacker")).toEqual({ map: "haven", side: "defender" }));
  it("handles a map this team has not played", () => expect(openOn(maps, "bind", "attacker")).toEqual({ map: "haven", side: "defender" }));
  it("stays on a chosen map even with nothing there", () => expect(openOn(maps, "split", "attacker", true)).toEqual({ map: "split", side: "attacker" }));
  it("falls back when no view has habits", () => {
    expect(openOn([m("split", 9, 0, 0)], "bind", "attacker")).toEqual({ map: "split", side: "attacker" });
    expect(openOn([], "bind", "attacker")).toEqual({ map: null, side: "attacker" });
  });
});
