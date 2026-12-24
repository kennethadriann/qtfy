// Pure logic for the scout board: which habits to show and where their markers go.
// Every number shown comes from data.ts loaders; this module only selects, groups and lays out.
import {
  type Cell, type Conf, type Insight, type LeagueCell, type MapMeta, type Who, type Worth,
  claimConfidence, toMap, worth, zoneLabel,
} from "../data";

export type Tone = "them" | "you" | "none";
export type Pos = Map<string, [number, number]>;

export interface Item {
  key: string;
  cell: Cell;
  w: Worth;
  conf: Conf;
  action: string | null;
  /** True for the export's own insight cards ("Know these first"). */
  top: boolean;
}

/** Board selection thresholds for habits beyond the insight cards (from the approved mockup). */
export const MIN_ROUNDS = 8;
export const MIN_Z = 1.5;
export const MAX_REST = 8;

export const isSpawn = (zone: string) => /^(Attacker|Defender) /.test(zone);
export const itemKey = (c: Pick<Cell, "ability" | "zone">) => `${c.ability}|${c.zone}`;

/** Zone label -> minimap unit-square position. */
export function zonePositions(meta: MapMeta): Pos {
  const pos: Pos = new Map();
  for (const c of meta.callouts) pos.set(zoneLabel(c), toMap(meta, c.x, c.y));
  return pos;
}

/** Colour tone from the viewer's side: what helps an opponent is "them", what helps the viewer is "you". */
export function toneOf(w: Worth, who: Who): Tone {
  if (w.effect !== "helps" && w.effect !== "hurts") return "none";
  return (w.effect === "helps") === (who === "self") ? "you" : "them";
}

export interface BuildOpts { agent?: string; ability?: string }

/** Insight cards first (in export order), then the strongest other plotted habits by usage z.
 *  Only habits with a tested label are plotted. Habits of agents not fielded lately (agent_recent === false) are never shown. */
export function buildItems(cells: Cell[], insights: Insight[], league: LeagueCell[], pos: Pos, opts: BuildOpts = {}): Item[] {
  const lg = new Map(league.map((l) => [itemKey(l), l]));
  const pass = (c: Cell) => (!opts.agent || c.agent === opts.agent) && (!opts.ability || c.ability === opts.ability);
  const plotted = cells.filter((c) => c.zone !== "ALL" && pos.has(c.zone) && !isSpawn(c.zone) && c.agent_recent !== false && pass(c));
  const make = (c: Cell, ins: Insight | null): Item => {
    const l = lg.get(itemKey(c));
    const w = worth(l?.league_impact ?? null, l?.league_impact_se ?? null, c.setup_share);
    const conf = ins ? ins.confidence
      : claimConfidence(c.usage_edge_confidence, w, l?.league_impact_confidence ?? null, l?.league_rounds_with_cast ?? 0);
    return { key: itemKey(c), cell: c, w, conf, action: ins?.action ?? null, top: ins !== null };
  };
  const top: Item[] = [];
  for (const i of insights) {
    const c = plotted.find((x) => x.ability === i.ability && x.zone === i.zone);
    if (c && !top.some((t) => t.key === itemKey(c))) top.push(make(c, i));
  }
  const rest = plotted
    .filter((c) => c.usage_edge_confidence !== "too_few" && c.rounds_with_cast >= MIN_ROUNDS && c.usage_z > MIN_Z && !top.some((t) => t.key === itemKey(c)))
    .sort((a, b) => b.usage_z - a.usage_z)
    .slice(0, MAX_REST)
    .map((c) => make(c, null));
  return [...top, ...rest];
}

// ---- marker collision layout ----

export interface Group {
  zone: string;
  items: number[];
  /** anchor (the callout) in px */
  ax: number; ay: number;
  /** placed centre in px */
  x: number; y: number;
  w: number; h: number;
}

export const tileSize = (W: number) => (W < 450 ? 28 : 44);

/** Group items by zone and push overlapping group boxes apart until none overlap (or 300 passes). */
export function layoutGroups(items: Pick<Item, "cell">[], pos: Pos, sel: number, W: number): Group[] {
  const sm = W < 450, t = tileSize(W);
  const byZone = new Map<string, number[]>();
  items.forEach((it, i) => {
    if (!pos.has(it.cell.zone)) return;
    const list = byZone.get(it.cell.zone) ?? [];
    list.push(i);
    byZone.set(it.cell.zone, list);
  });
  const B: Group[] = [...byZone.entries()].map(([zone, is]) => {
    const [u, v] = pos.get(zone)!;
    const on = is.includes(sel);
    return {
      zone, items: is, ax: u * W, ay: v * W, x: u * W, y: v * W,
      w: Math.max(is.length * (t + 8) + (on ? 16 : 4), zone.length * 7.4 + 16) + 6,
      h: t + (on ? (sm ? 42 : 52) : (sm ? 33 : 44)),
    };
  });
  const e = sm ? 26 : 0;
  for (let k = 0; k < 300; k++) {
    let hit = false;
    for (let i = 0; i < B.length; i++) {
      for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j];
        const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
        if (ox > 0 && oy > 0) {
          hit = true;
          if (ox < oy) { const s = ((a.x <= b.x ? 1 : -1) * ox) / 2; a.x -= s; b.x += s; }
          else { const s = ((a.y <= b.y ? 1 : -1) * oy) / 2; a.y -= s; b.y += s; }
        }
      }
    }
    for (const a of B) {
      a.x = Math.min(W - a.w / 2, Math.max(a.w / 2, a.x));
      a.y = Math.min(W + e - a.h / 2, Math.max(a.h / 2 - e, a.y));
    }
    if (!hit) break;
  }
  return B;
}

/** Groups pushed off their callout get a leader line back to it. */
export const needsLeader = (b: Group, all: Group[]) =>
  !all.some((o) => Math.abs(b.ax - o.x) < o.w / 2 + 4 && Math.abs(b.ay - o.y) < o.h / 2 + 4);

export interface Quiet { name: string; u: number; v: number }

/** Grey callout names for zones without markers, skipping any that would collide or leave the map. */
export function quietLabels(pos: Pos, groups: Group[], W: number): Quiet[] {
  const taken = new Set(groups.map((g) => g.zone));
  const used = groups.map((b) => [b.x - b.w / 2, b.y - b.h / 2, b.x + b.w / 2, b.y + b.h / 2]);
  const out: Quiet[] = [];
  for (const [z, [u, v]] of pos) {
    if (taken.has(z) || / Site$/.test(z)) continue;
    const name = isSpawn(z) ? z.replace(/^(\w+) Side.*/, "$1 side") : z;
    const w = name.length * 7 + 12;
    const r = [u * W - w / 2, v * W - 9, u * W + w / 2, v * W + 9];
    if (r[0] < 0 || r[2] > W || used.some((o) => r[0] < o[2] && o[0] < r[2] && r[1] < o[3] && o[1] < r[3])) continue;
    used.push(r);
    out.push({ name, u, v });
  }
  return out;
}

// ---- bomb sites from the minimap's own yellow areas ----

export interface SiteLetter { letter: string; u: number; v: number }

/** Recolours an RGBA n×n minimap in place: yellow site pixels become the site fill, everything else
 *  transparent. Returns one letter per site at the centroid of the pixels nearest its callout. */
export function paintSites(p: Uint8ClampedArray, n: number, pos: Pos): SiteLetter[] {
  const sites = [...pos.entries()].filter(([z]) => /^[ABC] Site$/.test(z));
  const acc = new Map<string, [number, number, number]>();
  for (let i = 0; i < p.length; i += 4) {
    const yellow = p[i + 3] > 120 && p[i] - p[i + 2] > 15;
    if (!yellow) { p[i + 3] = 0; continue; }
    const u = ((i / 4) % n) / n, v = Math.floor(i / 4 / n) / n;
    if (sites.length) {
      let best = sites[0], bd = Infinity;
      for (const s of sites) {
        const d = Math.hypot(s[1][0] - u, s[1][1] - v);
        if (d < bd) { bd = d; best = s; }
      }
      const a = acc.get(best[0]) ?? [0, 0, 0];
      a[0] += u; a[1] += v; a[2]++;
      acc.set(best[0], a);
    }
    p[i] = 255; p[i + 1] = 200; p[i + 2] = 70; p[i + 3] = 235;
  }
  return [...acc.entries()].map(([k, a]) => ({ letter: k[0], u: a[0] / a[2], v: a[1] / a[2] }));
}

/** Dots per row in the habit detail's round strip. */
export const stripColumns = (roundsPlayed: number) => (roundsPlayed > 60 ? 22 : 15);
