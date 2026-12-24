// Pure logic for the Sealed Brief view. No React here, so every rule is unit-tested.
import { type Brief, type BriefCall, type Conf, type Outcome, type Scorecard, type Side, CONF_TEXT, label } from "../data";

export const LICENCE_LINE = "Single-match results stay on the analyst's machine because of the data licence.";
export const RULE_LINE = "Right means the match landed closer to our number than to what other teams do.";
export const FLIP_MS = 120;

/** What may be shown before Reveal: the brief without its score and without any call results. */
export type SealedCall = Omit<BriefCall, "actual" | "rounds" | "rounds_with" | "outcome">;
export type SealedBrief = Omit<Brief, "score" | "calls"> & { calls: SealedCall[] };

export function sealCall(c: BriefCall): SealedCall {
  return {
    side: c.side, agent: c.agent, ability: c.ability, zone: c.zone, text: c.text,
    forecast: c.forecast, league: c.league, prior_rounds: c.prior_rounds, prior_with: c.prior_with,
    confidence: c.confidence,
  };
}
export function sealBrief(b: Brief): SealedBrief {
  return {
    id: b.id, us: b.us, opponent: b.opponent, team_id: b.team_id, event: b.event, played: b.played, map: b.map,
    prior_games: b.prior_games, calls: b.calls.map(sealCall),
  };
}

export type BriefsState = "loading" | "local_only" | "empty" | "ready";
/** undefined: still loading. null: the per-match file is not on this machine. */
export function briefsState(briefs: Brief[] | null | undefined): BriefsState {
  if (briefs === undefined) return "loading";
  if (briefs === null) return "local_only";
  return briefs.length === 0 ? "empty" : "ready";
}

/** Newest first (by date, then id). Never ranked by how well the brief did. */
export function sortBriefs(briefs: Brief[]): Brief[] {
  return [...briefs].sort((a, b) => (a.played < b.played ? 1 : a.played > b.played ? -1 : b.id - a.id));
}
/** The requested match, or the newest one. */
export function pickBrief(briefs: Brief[], id: number | null): Brief | null {
  const sorted = sortBriefs(briefs);
  return sorted.find((b) => b.id === id) ?? sorted[0] ?? null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2025-08-18" (or an ISO timestamp) -> "18 Aug 2025". Anything else is shown as given. */
export function dateLabel(played: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(played);
  if (!m) return played;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : played;
}
/** "Cloud9 vs G2 Esports, Haven, 18 Aug 2025" */
export function matchLabel(b: Pick<Brief, "us" | "opponent" | "map" | "played">): string {
  return `${b.us} vs ${b.opponent}, ${label(b.map)}, ${dateLabel(b.played)}`;
}
/** "Cloud9 13–8 G2 Esports" ([us, them]). */
export function scoreLabel(b: Pick<Brief, "us" | "opponent" | "score">): string {
  return `${b.us} ${b.score[0]}–${b.score[1]} ${b.opponent}`;
}

export const SIDE_HEADING: Record<Side, string> = { attacker: "When they attack", defender: "When they defend" };
/** Calls grouped by side, attack first, keeping the brief's order inside each group. Empty groups are dropped.
 *  `index` is the call's position in the brief, which drives the flip order. */
export function groupCalls<T extends { side: Side }>(calls: T[]): { side: Side; heading: string; calls: { call: T; index: number }[] }[] {
  return (["attacker", "defender"] as Side[])
    .map((side) => ({
      side, heading: SIDE_HEADING[side],
      calls: calls.map((call, index) => ({ call, index })).filter(({ call }) => call.side === side),
    }))
    .filter((g) => g.calls.length > 0);
}

/** Rate (0..1) -> "about X in 10" number. */
export const inTen = (rate: number) => Math.max(0, Math.min(10, Math.round(rate * 10)));
const often = (rate: number) => (inTen(rate) === 0 ? "under 1" : `${inTen(rate)}`);
export function expectLine(c: Pick<BriefCall, "forecast" | "league">): string {
  return `Expect about ${often(c.forecast)} in 10 rounds. Other teams: ${often(c.league)} in 10.`;
}
export const sampleLine = (c: Pick<BriefCall, "prior_with" | "prior_rounds">) =>
  `${c.prior_with} of ${c.prior_rounds} earlier rounds`;
export const confLine = (conf: Conf) => CONF_TEXT[conf];

export function happenedLine(c: Pick<BriefCall, "outcome" | "rounds" | "rounds_with">): string | null {
  if (c.outcome === "not_tested" || c.rounds <= 0) return null;
  return `Happened in ${c.rounds_with} of ${c.rounds} rounds`;
}
export const OUTCOME_ICON: Record<Outcome, string> = { right: "✓", wrong: "✗", not_tested: "–" };
export function outcomeText(c: Pick<BriefCall, "outcome" | "agent" | "rounds">): string {
  if (c.outcome === "right") return "Right";
  if (c.outcome === "wrong") return "Wrong";
  return c.rounds > 0 ? `Not tested: only ${c.rounds} rounds with ${label(c.agent)}` : `Not tested: they didn't play ${label(c.agent)}`;
}

export interface Tally { right: number; wrong: number; not_tested: number }
export function tally(calls: Pick<BriefCall, "outcome">[]): Tally {
  const t: Tally = { right: 0, wrong: 0, not_tested: 0 };
  for (const c of calls) t[c.outcome] += 1;
  return t;
}
/** "6 right, 2 wrong, 1 not tested" */
export const tallyLine = (t: Tally) => `${t.right} right, ${t.wrong} wrong, ${t.not_tested} not tested`;

/** Three marks on a 0..100 track: other teams, our call, what happened (null when not tested). */
export interface Track { league: number; forecast: number; actual: number | null }
const toPct = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 10;
export function trackMarks(c: Pick<BriefCall, "league" | "forecast" | "actual" | "outcome">): Track {
  return {
    league: toPct(c.league), forecast: toPct(c.forecast),
    actual: c.outcome === "not_tested" || c.actual === null ? null : toPct(c.actual),
  };
}

export interface LabelShare { conf: Conf; name: string; tested: number; right: number; share: number | null }
/** Right share of tested calls for the labels a coach would act on (solid, maybe). */
export function labelShares(sc: Scorecard): LabelShare[] {
  return (["solid", "maybe"] as Conf[]).flatMap((conf) => {
    const l = sc.labels[conf];
    if (!l) return [];
    return [{ conf, name: CONF_TEXT[conf], tested: l.tested, right: l.right, share: l.tested > 0 ? l.right / l.tested : null }];
  });
}
export const briefsLine = (sc: Pick<Scorecard, "briefs">) => `Across ${sc.briefs.toLocaleString("en-US")} past briefs`;

/** Scorecard bins as points in the unit square (said on x, happened on y), radius by sample size. */
export function binPoints(bins: Scorecard["bins"]): { bin: number; x: number; y: number; r: number; n: number }[] {
  const live = bins.filter((b) => b.n > 0);
  const max = Math.max(1, ...live.map((b) => b.n));
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return live.map((b) => ({ bin: b.bin, x: clamp(b.said), y: clamp(b.happened), r: 0.012 + 0.028 * Math.sqrt(b.n / max), n: b.n }));
}
