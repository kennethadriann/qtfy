// Team plays: skills they use together, and which defence stacks go with a skill. Pure logic, no React.

import { type Combo, type StackSite, type StackTell, type Stacks, type Who, label, pct } from "../data";
import { clockText } from "./rounds";

const they = (who: Who) => (who === "self" ? "You" : "They");
const secs = (n: number) => `${n} second${n === 1 ? "" : "s"}`;

// ---- combos ----

/** An opening play starts as barriers drop; anything later happens during the round. */
export const OPENING_S = 3;
export const isOpening = (c: Pick<Combo, "first">) => c.first <= OPENING_S;
export const comboWhen = (c: Pick<Combo, "first">) =>
  isOpening(c) ? "As barriers drop" : `Usually around ${clockText(c.first, false)} on the round timer`;
export const partText = ([agent, ability, zone]: Combo["parts"][number]) => `${label(agent)} ${label(ability)} from ${zone}`;
/** When a part comes in, counted from the first one. */
export function delayText(after: number, index: number): string {
  if (index === 0) return "First";
  const s = Math.round(after);
  if (s < 1) return "Same moment";
  return index === 1 ? `${secs(s)} later` : `${secs(s)} after the first`;
}
export const comboCount = (c: Combo) => `${c.rounds} of ${c.of} rounds with these agents (${pct(c.rounds / c.of)}). Other teams: ${pct(c.league)}.`;
export const comboRead = (c: Combo, who: Who): string => {
  const [agent, ability, zone] = c.parts[0];
  const rest = c.parts.slice(1).map(([a, b]) => `${label(a)} ${label(b)}`).join(" and ");
  return who === "self"
    ? `Opponents who see ${label(ability)} from ${zone} can watch for ${rest}. Change the order or the spot.`
    : `When you see ${label(agent)} ${label(ability)} from ${zone}, watch for ${rest}.`;
};
export const COMBO_NOTE = "Two or three skills from different agents within 5 seconds. Only combos they repeat across games, clearly more than other teams.";

// ---- stacks ----

export interface StackRow extends StackSite { most: boolean }
/** One row per site, A first. The most stacked site is marked (first site wins a tie). */
export function stackRows(s: Stacks): StackRow[] {
  const rows = [...s.sites].sort((a, b) => a.area.localeCompare(b.area));
  const top = rows.reduce<StackSite | null>((m, r) => (r.stacked > (m?.stacked ?? 0) ? r : m), null);
  return rows.map((r) => ({ ...r, most: r === top }));
}
export const stackCount = (r: StackSite, s: Stacks) => `${r.stacked} of ${s.rounds} rounds. ${r.avg.toFixed(1)} defenders on average`;
export const tellTitle = (t: StackTell) => `${label(t.agent)} ${label(t.ability)} from ${t.zone}`;
export const tellText = (t: StackTell, who: Who) =>
  `${they(who)} had 3 or more on ${t.area} in ${t.stacked} of ${t.rounds} rounds (${pct(t.stacked / t.rounds)}). Usually ${pct(t.usual)}.`;
/** What to do about the tells, once per site. */
export const tellReads = (ts: StackTell[], who: Who) => [...new Map(ts.map((t) => [t.area, tellRead(t, who)])).values()];
export const tellRead = (t: StackTell, who: Who) =>
  who === "self" ? `This gives away your ${t.area} stack. Use it on other set-ups too.`
    : `See it early? ${t.forecast >= 0.5 ? `${t.area} is likely stacked` : `They stack ${t.area} more often than usual`}, so a fast hit elsewhere is better. After 30 seconds it tells you little.`;
export const noTells = (who: Who) => `No skill clearly gives ${who === "self" ? "your" : "their"} stacks away on this map.`;
export const STACK_NOTE = "Counted 10 seconds after barriers drop. In later games, signals this strong came true 59% of the time, against a usual 40%. By 30 seconds they are gone, so they only help a fast hit.";
