// Wording and selection for the match-plan tiles: where their traps go, who they play now, rounds to watch.
// Every number comes from data.ts loaders; this module only picks, orders and words them.
import { type Circuit, type Form, type IndexTeamMap, type PlantArea, type Side, type TrapArea, type Watch, type WatchRound, type Who, label } from "../data";
import { dateLabel } from "../brief/model";

// ---- which tiles, and how they fill the 12-column grid ----

export type Tile = "trap" | "lineup" | "compare" | "scans" | "stacks" | "combos" | "rounds" | "watch";
export interface Layout {
  /** The tile under the habit detail, next to the map. null: the habit detail takes both rows. */
  side: "trap" | "lineup" | null;
  /** Tiles below the map, in order, with their column span. Each row adds up to 12. */
  rows: { tile: Tile; span: 4 | 8 | 12 }[];
}
export function boardLayout(has: Record<Tile, boolean>): Layout {
  const side = has.trap ? "trap" : has.lineup ? "lineup" : null;
  const lineup = has.lineup && side !== "lineup";
  const rows: Layout["rows"] = [];
  if (has.compare && lineup) rows.push({ tile: "compare", span: 8 }, { tile: "lineup", span: 4 });
  else if (has.compare) rows.push({ tile: "compare", span: 12 });
  else if (lineup) rows.push({ tile: "lineup", span: 12 });
  if (has.scans) rows.push({ tile: "scans", span: 12 });
  if (has.stacks) rows.push({ tile: "stacks", span: 12 });
  if (has.combos) rows.push({ tile: "combos", span: 12 });
  if (has.rounds) rows.push({ tile: "rounds", span: 12 });
  if (has.watch) rows.push({ tile: "watch", span: 12 });
  return { side, rows };
}

// ---- which map and side to open ----

/** The view closest to the one asked for that has headline habits: same map and side, then the same map's other
 *  side, then the team's most played map (`stay` keeps the map). With none anywhere, the asked-for view if it exists. */
export function openOn(maps: IndexTeamMap[], map: string | null, side: Side, stay = false): { map: string | null; side: Side } {
  const sides: Side[] = side === "attacker" ? ["attacker", "defender"] : ["defender", "attacker"];
  const same = maps.find((m) => m.map === map);
  const rest = stay ? [] : maps.filter((m) => m !== same).sort((a, b) => b.rounds - a.rounds);
  for (const m of same ? [same, ...rest] : rest) {
    const s = sides.find((x) => m.headlines[x] > 0);
    if (s) return { map: m.map, side: s };
  }
  return { map: same?.map ?? rest[0]?.map ?? null, side };
}

// ---- where their traps go ----

/** Our own team in the same circuit, whose plants are shown next to an opponent's traps. */
export const ownTeamName = (c: Circuit) => (c === "Game Changers" ? "Cloud9 GC" : "Cloud9");

export interface TrapRow extends TrapArea { lightest: boolean; plants: number | null }

/** One row per site, A first. The lowest trap rate is marked lightest (first site wins a tie). */
export function trapRows(traps: TrapArea[], plants: PlantArea[] | null = null): TrapRow[] {
  const sorted = [...traps].sort((a, b) => a.area.localeCompare(b.area));
  const low = lowest(sorted, (t) => t.rate);
  return sorted.map((t) => ({
    ...t, lightest: t.area === low,
    plants: plants ? plants.find((p) => p.area === t.area)?.plants ?? 0 : null,
  }));
}
function lowest(ts: TrapArea[], f: (t: TrapArea) => number): string | null {
  let best: TrapArea | null = null;
  for (const t of ts) if (!best || f(t) < f(best)) best = t;
  return best?.area ?? null;
}

/** The sentence under the lightest site. */
export function lightestNote(traps: TrapArea[], team: string, who: Who): string | null {
  const site = lowest(traps, (t) => t.rate);
  if (site === null) return null;
  if (lowest(traps, (t) => t.league_rate) === site) return `Every team leaves ${site} lighter on this map.`;
  return who === "self" ? `You leave ${site} lighter than other teams do.` : `${team} leaves ${site} lighter than other teams do.`;
}
export const trapCount = (t: Pick<TrapArea, "rounds" | "rounds_with_trap" | "games">) =>
  `${t.rounds_with_trap} of ${t.rounds} defense rounds, last ${t.games === 1 ? "game" : `${t.games} games`}`;
export function plantText(n: number): string {
  if (n === 0) return "We never planted here";
  return n === 1 ? "We planted here once" : `We planted here ${n} times`;
}
export const TRAP_FOOTNOTE = "Going away from the trapped site won slightly more often. A lean, not proof.";

// ---- who they play now ----

export function lineupText(f: Pick<Form, "settled" | "recent_games">): string {
  return f.settled ? `Same five in the last ${f.recent_games} games` : `Changed within the last ${f.recent_games} games`;
}
/** "2 of 3" for agents that did not play every recent game, else null. */
export const agentShare = (games: number, f: Pick<Form, "recent_games">) =>
  (games < f.recent_games ? `${games} of ${f.recent_games}` : null);
export const seasonText = (f: Pick<Form, "season">) => `Data up to the ${f.season} season`;
export function droppedText(dropped: string[], who: Who): string | null {
  if (!dropped.length) return null;
  const names = dropped.map(label).join(", ");
  return who === "self"
    ? `You have not played these lately: ${names}. Ignore older notes about them.`
    : `Not seen lately: ${names}. Ignore older notes about them.`;
}
export const STALE_NOTE = "Old data: check recent VODs";

// ---- rounds to watch ----

/** Rounds per group, so up to 6 in all. */
export const PER_GROUP = 3;
export interface WatchPlan { habit: string; worked: WatchRound[]; beaten: WatchRound[] }
/** Rounds for this team, map and side, split by outcome in export order. null when there is nothing to watch. */
export function watchFor(watch: Watch | null | undefined, teamId: string, map: string, side: Side): WatchPlan | null {
  const w = watch?.[teamId]?.[map]?.[side];
  if (!w || !w.rounds?.length) return null;
  return {
    habit: w.habit,
    worked: w.rounds.filter((r) => r.won).slice(0, PER_GROUP),
    beaten: w.rounds.filter((r) => !r.won).slice(0, PER_GROUP),
  };
}
/** "vs Example Team, 3 Mar 2025, round 9 at 4-4" */
export const roundTitle = (r: WatchRound) =>
  `vs ${r.opponent}, ${dateLabel(r.played)}, round ${r.round} at ${r.score[0]}-${r.score[1]}`;
/** "0:30 into the round, about 20:15 into the map" */
export const roundClock = (r: WatchRound) => `${r.clock} into the round, about ${r.into_map} into the map`;
/** "Players alive went from 1v1 to 1v0" */
export const aliveText = (r: WatchRound) => r.alive[0] === r.alive[2] && r.alive[1] === r.alive[3]
  ? `Players alive: ${r.alive[0]}v${r.alive[1]}`
  : `Players alive went from ${r.alive[0]}v${r.alive[1]} to ${r.alive[2]}v${r.alive[3]}`;
