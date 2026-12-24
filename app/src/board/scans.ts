// Their usual scans: where they stand and which way they aim. Pure logic, no React.

import { type MapMeta, type Scan, type Who, label, pct } from "../data";
import { type Pos } from "./model";
import { whenText } from "./rounds";

export interface Arrow { x1: number; y1: number; x2: number; y2: number }
/** Arrow for the aim, as shares (0 to 1) of the minimap. The length means nothing: only the direction is known. */
export function scanArrow(s: Pick<Scan, "zone" | "deg">, meta: Pick<MapMeta, "xMultiplier" | "yMultiplier">, pos: Pos, len = 0.15): Arrow | null {
  const p = pos.get(s.zone);
  if (!p) return null;
  const a = (s.deg * Math.PI) / 180;
  const u = Math.sin(a) * meta.xMultiplier, v = Math.cos(a) * meta.yMultiplier;   // the minimap swaps the axes
  const m = Math.hypot(u, v);
  return m ? { x1: p[0], y1: p[1], x2: p[0] + (u / m) * len, y2: p[1] + (v / m) * len } : null;
}
export const scanTitle = (s: Scan) => `${label(s.agent)} ${label(s.ability)} from ${s.zone}${s.toward ? `, aiming towards ${s.toward}` : ""}`;
export const scanCount = (s: Scan) => `${s.rounds_with_cast} of ${s.rounds_played} rounds with ${label(s.agent)}.`;
export const scanAim = (s: Scan) => `Same direction in ${s.k} of ${s.n} (${pct(s.k / s.n)}). Other teams: ${pct(s.others)}.`;
export const scanWhen = (s: Scan) => whenText(s);
export const scanLead = (who: Who) => `Where ${who === "self" ? "you stand and the way you" : "they stand and the way they"} usually aim.`;
export const SCAN_NOTE = "Arrows show direction, not where the scan lands or who it finds: the data does not record that. In later games, directions we called at 60% or more held in 78% of scans (67% for other teams from the same spot).";
