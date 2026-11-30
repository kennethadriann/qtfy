import { useMemo } from "react";
import {
  type Cell, type LeagueCell, type MapMeta, type Side, type Who, type Worth,
  label, minimapUrl, pct, toMap, worth, worthShort, zoneLabel,
} from "./data";

export type Mode = "habits" | "worth";

export interface ZoneSummary {
  zone: string;
  u: number; v: number;
  top: Cell | null;           // the zone's strongest habit (highest usage z) under the current filter
  topMatter: Cell | null;     // the zone's most meaningful cell: habit × real league effect (same idea as the cards)
  matterW: Worth;             // judged worth of topMatter
  matter: number | null;      // league worth of topMatter (caster's side)
  usage: number;              // highest usage rate among the zone's cells
  edge: number;               // usage_z of the top cell
  worth: number | null;       // league worth of the top cell's ability from this zone (caster's side)
  worthW: Worth;              // the same, judged: helps / hurts / none / unknown
  worthConf: LeagueCell["league_impact_confidence"] | null;
}

export function summarise(meta: MapMeta, cells: Cell[], league: LeagueCell[]): ZoneSummary[] {
  const lg = new Map(league.map((l) => [`${l.ability}|${l.zone}`, l]));
  const byZone = new Map<string, Cell[]>();
  for (const c of cells) {
    if (c.zone === "ALL") continue;
    const list = byZone.get(c.zone) ?? [];
    list.push(c);
    byZone.set(c.zone, list);
  }
  const out: ZoneSummary[] = [];
  for (const co of meta.callouts) {
    const zone = zoneLabel(co);
    if (zone.startsWith("Attacker ") || zone.startsWith("Defender ")) continue;  // spawn-side areas: noise for scouting
    const [u, v] = toMap(meta, co.x, co.y);
    const list = byZone.get(zone) ?? [];
    const top = list.reduce<Cell | null>((a, c) => (!a || c.usage_z > a.usage_z ? c : a), null);
    const l = top ? lg.get(`${top.ability}|${zone}`) : undefined;
    let topMatter: Cell | null = null, bestScore = -1, matterW: Worth = { effect: "unknown", size: null, per_rounds: null }, matter: number | null = null;
    for (const c of list) {
      const lc = lg.get(`${c.ability}|${zone}`);
      const w = worth(lc?.league_impact ?? null, lc?.league_impact_se ?? null);
      const real = w.effect === "helps" || w.effect === "hurts" ? Math.min(Math.abs(lc!.league_impact!) / 0.03, 1) : 0;
      const sc = Math.max(c.usage_z, 0) * (0.25 + real) + (w.effect === "unknown" ? -1e-6 : 0);
      if (sc > bestScore) { bestScore = sc; topMatter = c; matterW = w; matter = lc?.league_impact ?? null; }
    }
    out.push({
      zone, u, v, top, topMatter, matterW, matter,
      usage: list.reduce((m, c) => Math.max(m, c.usage_rate), 0),
      edge: top?.usage_z ?? 0,
      worth: l?.league_impact ?? null,
      worthW: worth(l?.league_impact ?? null, l?.league_impact_se ?? null),
      worthConf: l?.league_impact_confidence ?? null,
    });
  }
  return out;
}

export interface LabelItem { zone: string; u: number; v: number; r: number; priority: number }
export interface LabelPos { x: number; y: number }
export interface PlaceOpts {
  gap?: number;                                    // space between circle and label box
  obstacles?: { u: number; v: number; r: number }[]; // extra circles (without labels) to keep clear of
}
interface Box { x0: number; y0: number; x1: number; y1: number }

export const LABEL_H = 0.026;
export const labelWidth = (zone: string) => 0.0105 * zone.length + 0.006;
const LABEL_GAP = 0.006;

/** Label box centres around a circle, in preference order: above, below, right, left. */
export function labelCandidates(it: LabelItem, gap = LABEL_GAP): LabelPos[] {
  const w = labelWidth(it.zone), h = LABEL_H;
  return [
    { x: it.u, y: it.v - it.r - gap - h / 2 },
    { x: it.u, y: it.v + it.r + gap + h / 2 },
    { x: it.u + it.r + gap + w / 2, y: it.v },
    { x: it.u - it.r - gap - w / 2, y: it.v },
  ];
}

export function labelBox(zone: string, p: LabelPos): Box {
  const w = labelWidth(zone), h = LABEL_H;
  return { x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inside = (b: Box) => b.x0 >= 0 && b.y0 >= 0 && b.x1 <= 1 && b.y1 <= 1;

/**
 * Greedy label placement in the SVG unit square. Higher priority first; each label takes the first
 * candidate (above, below, right, left) that stays inside the square and clears every placed label
 * box and every other circle's bounding square. Labels that fit nowhere map to null (hidden).
 */
export function placeLabels(items: LabelItem[], opts: PlaceOpts = {}): Map<string, LabelPos | null> {
  const gap = opts.gap ?? LABEL_GAP;
  const circles = [
    ...items.map((it, i) => ({ i, sq: { x0: it.u - it.r, y0: it.v - it.r, x1: it.u + it.r, y1: it.v + it.r } })),
    ...(opts.obstacles ?? []).map((o) => ({ i: -1, sq: { x0: o.u - o.r, y0: o.v - o.r, x1: o.u + o.r, y1: o.v + o.r } })),
  ];
  // stable: ties keep input order, so the same input always gives the same output
  const order = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.priority - a.it.priority || a.i - b.i);
  const placed: Box[] = [];
  const out = new Map<string, LabelPos | null>();
  for (const { it, i } of order) {
    let pos: LabelPos | null = null;
    for (const c of labelCandidates(it, gap)) {
      const b = labelBox(it.zone, c);
      if (!inside(b)) continue;
      if (placed.some((p) => overlaps(p, b))) continue;
      if (circles.some((o) => o.i !== i && overlaps(o.sq, b))) continue;
      pos = c; placed.push(b);
      break;
    }
    out.set(it.zone, pos);
  }
  return out;
}

/** Position for a label that must be shown: first candidate inside the square, collisions ignored. */
function forcedLabel(it: LabelItem): LabelPos {
  const cs = labelCandidates(it);
  const c = cs.find((p) => inside(labelBox(it.zone, p))) ?? cs[0];
  const w = labelWidth(it.zone);
  return { x: Math.min(Math.max(c.x, w / 2), 1 - w / 2), y: Math.min(Math.max(c.y, LABEL_H / 2), 1 - LABEL_H / 2) };
}

interface Props {
  meta: MapMeta; zones: ZoneSummary[]; side: Side; mode: Mode; who: Who;
  selected: string | null; onSelect: (z: string | null) => void;
  hovered?: string | null; onHover?: (z: string | null) => void;
  pulseKey?: number;          // bump to restart the selected zone's pulse
  /** The zone the page is about (the top card): drawn with a glow and a pinned label chip. */
  spotlight?: { zone: string; kicker: string; title: string; value: string; sub: string; tone: "them" | "you" | "none" } | null;
}

const R_MIN = 0.012, R_MAX = 0.05;
const radius = (z: ZoneSummary) => (z.top !== null ? R_MIN + (R_MAX - R_MIN) * Math.sqrt(Math.min(z.usage, 1)) : 0.006);

/** Colour from the VIEWER's side: good for you (blue) / good for them (magenta). */
function worthClass(w: Worth, who: Who): string {
  if (w.effect === "unknown") return " zone-unknown";
  if (w.effect === "none") return " zone-none";
  const goodForViewer = (w.effect === "helps") === (who === "self");
  return goodForViewer ? " zone-you" : " zone-them";
}

export function MapBoard({ meta, zones, side, mode, who, selected, onSelect, hovered = null, onHover, pulseKey = 0, spotlight = null }: Props) {
  const spot = spotlight ? zones.find((z) => z.zone === spotlight.zone && z.top !== null) ?? null : null;
  const sorted = useMemo(() => [...zones].sort((a, b) => a.usage - b.usage), [zones]);
  const labelItems = useMemo(() => zones.filter((z) => z.top !== null).map((z) => {
    const r = radius(z);
    return { zone: z.zone, u: z.u, v: z.v, r, priority: r + (z.zone === selected ? 1 : 0) };
  }), [zones, selected]);
  const placement = useMemo(() => placeLabels(labelItems, {
    obstacles: zones.filter((z) => z.top === null).map((z) => ({ u: z.u, v: z.v, r: radius(z) })),
  }), [labelItems, zones]);
  const forced = [selected, hovered].filter((z, i, a): z is string => z !== null && a.indexOf(z) === i);
  const labels = [
    ...labelItems.filter((it) => !forced.includes(it.zone) && placement.get(it.zone))
      .map((it) => ({ it, pos: placement.get(it.zone)!, top: false })),
    ...forced.map((zn) => labelItems.find((it) => it.zone === zn)).filter((it): it is LabelItem => !!it)
      .map((it) => ({ it, pos: placement.get(it.zone) ?? forcedLabel(it), top: true })),
  ];
  return (
    <figure className="board" data-side={side}>
      <div className="board-stage">
      <svg viewBox="0 0 1 1" role="group" aria-label={`${meta.name} minimap with utility zones`}>
        <defs>
          <radialGradient id="spot-glow">
            <stop offset="0%" className={`glow-stop glow-${spotlight?.tone ?? "none"}`} stopOpacity="0.55" />
            <stop offset="100%" className={`glow-stop glow-${spotlight?.tone ?? "none"}`} stopOpacity="0" />
          </radialGradient>
        </defs>
        <image href={minimapUrl(meta.slug)} x="0" y="0" width="1" height="1" className="board-map" />
        {spot && <circle cx={spot.u} cy={spot.v} r={0.11} fill="url(#spot-glow)" aria-hidden="true" />}
        {sorted.map((z) => {
          const active = z.top !== null;
          const r = radius(z);
          const isTell = active && z.top!.usage_edge_confidence === "solid" && z.edge > 0;
          let cls = "zone";
          if (!active) cls += " zone-empty";
          else if (mode === "habits") cls += isTell ? " zone-tell" : z.edge > 0 ? " zone-above" : " zone-below";
          else cls += worthClass(z.matterW, who);
          if (selected === z.zone) cls += " zone-selected";
          if (hovered === z.zone) cls += " zone-hover";
          const strength = mode === "worth" && z.matter !== null && (z.matterW.effect === "helps" || z.matterW.effect === "hurts")
            ? 0.45 + 0.55 * Math.min(Math.abs(z.matter) / 0.05, 1) : 1;
          const shown = mode === "worth" ? z.topMatter : z.top;
          const title = active && shown
            ? `${z.zone} (where they stand when they use it): ${label(shown.ability)} in ${shown.rounds_with_cast}/${shown.rounds_played} rounds (${pct(shown.usage_rate)}), league ${pct(shown.league_usage_rate)}. ${worthShort(mode === "worth" ? z.matterW : z.worthW, who)}.`
            : `${z.zone}: no utility from here`;
          return (
            <g key={selected === z.zone ? `${z.zone}#${pulseKey}` : z.zone} className={cls} data-zone={z.zone}
               transform={`translate(${z.u} ${z.v})`}
               role="button" tabIndex={active ? 0 : -1} aria-label={title} aria-pressed={selected === z.zone}
               onMouseEnter={() => active && onHover?.(z.zone)} onMouseLeave={() => onHover?.(null)}
               onFocus={() => active && onHover?.(z.zone)} onBlur={() => onHover?.(null)}
               onClick={() => active && onSelect(selected === z.zone ? null : z.zone)}
               onKeyDown={(e) => { if (active && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(selected === z.zone ? null : z.zone); } }}>
              <title>{title}</title>
              <circle r={r} style={{ fillOpacity: active ? strength : 1 }} />
            </g>
          );
        })}
        <g className="zone-labels" aria-hidden="true">
          {labels.map(({ it, pos, top }) => {
            const w = labelWidth(it.zone);
            const side = Math.abs(pos.x - it.u) < 1e-9 ? "middle" : pos.x > it.u ? "start" : "end";
            const x = side === "middle" ? pos.x : side === "start" ? pos.x - w / 2 : pos.x + w / 2;
            return (
              <text key={it.zone} x={x} y={pos.y} textAnchor={side} dominantBaseline="central"
                    className={`zone-label${top ? " zone-label-top" : ""}`} data-zone={it.zone}>{it.zone}</text>
            );
          })}
        </g>
      </svg>
      {spot && spotlight && (
        <div className={`spot-chip${spot.u > 0.62 ? " spot-chip-left" : ""}`}
             style={{ left: `${spot.u * 100}%`, top: `${spot.v * 100}%` }}>
          <p className="spot-kicker">{spotlight.kicker}</p>
          <p className="spot-title">{spotlight.title} <span className={`spot-value tone-${spotlight.tone}`}>{spotlight.value}</span></p>
          <p className="spot-sub">{spotlight.sub}</p>
        </div>
      )}
      </div>
    </figure>
  );
}
