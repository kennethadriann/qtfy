// The rounds behind one habit: which round, and when in it. Local data only (see loadRounds in data.ts).
import { type Cell, type HabitRounds, type Side, type Who, pct } from "../data";

/** Seconds on the round timer when barriers drop. The feed's own clock agrees to within a second. */
export const ROUND_SECONDS = 100;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export type Band = "setup" | "b0" | "b1" | "b2" | "b3" | "b4" | "plant";
/** Timer bands in round order. Live bands are 20 seconds each. */
export const BANDS: { id: Band; text: string }[] = [
  { id: "setup", text: "Before barriers" },
  { id: "b0", text: "1:40 to 1:20" }, { id: "b1", text: "1:20 to 1:00" }, { id: "b2", text: "1:00 to 0:40" },
  { id: "b3", text: "0:40 to 0:20" }, { id: "b4", text: "0:20 to 0:00" },
  { id: "plant", text: "After the plant" },
];
export function bandOf(first: number, planted: boolean): Band {
  if (planted) return "plant";
  if (first < 0) return "setup";
  return `b${Math.min(4, Math.floor(first / 20))}` as Band;
}

/** What the round timer shows at the first cast. The timer is hidden after a plant, so that gets words. */
export function clockText(first: number, planted: boolean): string {
  if (planted) return "After plant";
  return first < 0 ? "Setup" : mmss(Math.max(0, ROUND_SECONDS - first));
}

/** The next enemy kill after the skill. `first` when nobody had died yet, so it was first blood. */
export interface NextKill { ours: boolean; first: boolean; after: number }
/** Short words for a round's chip. */
export function nextText(n: NextKill | null): string {
  if (!n) return "No kill after";
  return `${n.ours ? "Got" : "Lost"} ${n.first ? "first blood" : "the next kill"}`;
}

export interface UsedRound {
  round: number; band: Band; clock: string; won: boolean;
  next: NextKill | null;
  /** The spike went down after the skill. */
  planted: boolean;
  /** Their score, then the opponent's, before the round. null when the feed missed a round. */
  score: [number, number] | null;
  /** One sentence with everything needed to find it in a VOD. */
  detail: string;
}
export interface GameRounds {
  key: string; opponent: string; played: string; score: [number, number];
  /** Rounds on this side with the agent fielded, and the ones where the habit happened. */
  fielded: number; used: UsedRound[];
}
export interface Drill {
  used: number; fielded: number; won: number;
  /** Rounds where it came before first blood, how many of those they got, and rounds with a plant after it. */
  openings: number; opened: number; plants: number;
  bands: { id: Band; text: string; n: number }[];
  games: GameRounds[];
}

function detail(r: Omit<UsedRound, "detail">, first: number, live: number, plant: number | null, who: Who): string {
  const when = r.band === "setup" ? "set up before barriers drop"
    : r.band === "plant" ? `${mmss(first)} after barriers drop, after the plant`
      : `at ${r.clock} on the round timer, ${mmss(first)} after barriers drop`;
  // Buy-phase casts can sit behind a long pause, so point at the barrier drop instead.
  const at = mmss(Math.max(0, live + Math.max(0, first)));
  const [us, them] = who === "self" ? ["You", "The opponent"] : ["They", "The opponent"];
  const secs = r.next ? Math.round(r.next.after) : 0;
  const next = !r.next ? "Nobody died after it."
    : `${r.next.ours ? us : them} got ${r.next.first ? "first blood" : "the next kill"} ${secs} second${secs === 1 ? "" : "s"} ${r.band === "setup" ? "after barriers drop" : "later"}.`;
  const spike = r.planted && plant !== null ? ` Spike planted ${mmss(plant)} after barriers drop.` : r.band === "plant" ? "" : " No plant.";
  return `Round ${r.round}${r.score ? ` at ${r.score[0]}-${r.score[1]}` : ""}, ${when}. ${next}${spike} ${r.won ? "Round won" : "Round lost"}. `
    + `About ${at} into the map${r.band === "setup" ? ", when barriers drop" : ""}.`;
}

/** Every game where the agent was fielded, newest first. null when there is nothing to show. */
export function drill(data: HabitRounds | null | undefined, map: string, side: Side,
  cell: Pick<Cell, "ability" | "zone" | "agent">, who: Who = "them"): Drill | null {
  const m = data?.[map];
  const hits = m?.[side].habits[`${cell.ability}|${cell.zone}`];
  const fielded = m?.[side].agents[cell.agent];
  if (!m || !hits?.length || !fielded) return null;
  const games: GameRounds[] = [];
  m.games.forEach((g, i) => {
    const on = fielded[i];
    if (!on) return;
    const info = new Map((m.rounds[i] ?? []).map((r) => [r[0], r]));
    const used = hits.filter((h) => h[0] === i).flatMap(([, round, first, planted, by, nextAt, blood, plant]) => {
      const r = info.get(round);
      if (!r) return [];
      const base = {
        round, band: bandOf(first, planted), clock: clockText(first, planted), won: r[3],
        next: by === 0 || nextAt === null ? null : { ours: by === 1, first: blood, after: nextAt - Math.max(0, first) },
        planted: plant !== null && !planted,
        score: r[1] === null || r[2] === null ? null : [r[1], r[2]] as [number, number],
      };
      return [{ ...base, detail: detail(base, first, r[4], plant, who) }];
    });
    games.push({ key: `${g.played}|${g.opponent}|${i}`, opponent: g.opponent, played: g.played, score: g.score, fielded: on.length, used });
  });
  const all = games.flatMap((g) => g.used);
  return {
    used: all.length, fielded: games.reduce((n, g) => n + g.fielded, 0), won: all.filter((r) => r.won).length,
    openings: all.filter((r) => r.next?.first).length, opened: all.filter((r) => r.next?.first && r.next.ours).length,
    plants: all.filter((r) => r.planted).length,
    bands: BANDS.map((b) => ({ ...b, n: all.filter((r) => r.band === b.id).length })), games,
  };
}

/** Typical timing from the public aggregates, so it also works without the local files. */
export function whenText(c: Pick<Cell, "setup_share" | "median_cast_s">): string | null {
  if (c.setup_share >= 0.5) return "Usually set up before barriers drop.";
  if (c.median_cast_s === null) return null;
  if (c.median_cast_s < 0) return "Usually set up before barriers drop.";
  return `Usually first used around ${mmss(Math.max(0, ROUND_SECONDS - c.median_cast_s))} on the round timer.`;
}

/** Enough first bloods to say anything about them. */
export const MIN_OPENINGS = 8;
/** What usually follows, from the public aggregates. Even teams split first blood 50/50. */
export function afterText(c: Pick<Cell, "opening_rounds" | "opening_won">, who: Who): string | null {
  const n = c.opening_rounds ?? 0, k = c.opening_won ?? 0;
  if (n < MIN_OPENINGS) return null;
  return `After it, ${who === "self" ? "you" : "they"} got first blood in ${k} of ${n} rounds (${pct(k / n)}).`;
}
