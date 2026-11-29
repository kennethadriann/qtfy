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
    if (zone.endsWith(" Spawn")) continue;        // spawn casts are noise for scouting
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

interface Props {
  meta: MapMeta; zones: ZoneSummary[]; side: Side; mode: Mode; who: Who;
  selected: string | null; onSelect: (z: string | null) => void;
}

const R_MIN = 0.012, R_MAX = 0.05;

/** Colour from the VIEWER's side: good for you (blue) / good for them (magenta). */
function worthClass(w: Worth, who: Who): string {
  if (w.effect === "unknown") return " zone-unknown";
  if (w.effect === "none") return " zone-none";
  const goodForViewer = (w.effect === "helps") === (who === "self");
  return goodForViewer ? " zone-you" : " zone-them";
}

export function MapBoard({ meta, zones, side, mode, who, selected, onSelect }: Props) {
  const sorted = useMemo(() => [...zones].sort((a, b) => a.usage - b.usage), [zones]);
  return (
    <figure className="board" data-side={side}>
      <svg viewBox="0 0 1 1" role="group" aria-label={`${meta.name} minimap with utility zones`}>
        <image href={minimapUrl(meta.slug)} x="0" y="0" width="1" height="1" className="board-map" />
        {sorted.map((z) => {
          const active = z.top !== null;
          const r = active ? R_MIN + (R_MAX - R_MIN) * Math.sqrt(Math.min(z.usage, 1)) : 0.006;
          const isTell = active && z.top!.usage_edge_confidence === "solid" && z.edge > 0;
          let cls = "zone";
          if (!active) cls += " zone-empty";
          else if (mode === "habits") cls += isTell ? " zone-tell" : z.edge > 0 ? " zone-above" : " zone-below";
          else cls += worthClass(z.matterW, who);
          if (selected === z.zone) cls += " zone-selected";
          const strength = mode === "worth" && z.matter !== null && (z.matterW.effect === "helps" || z.matterW.effect === "hurts")
            ? 0.45 + 0.55 * Math.min(Math.abs(z.matter) / 0.05, 1) : 1;
          const shown = mode === "worth" ? z.topMatter : z.top;
          const title = active && shown
            ? `${z.zone} (where they stand when they use it): ${label(shown.ability)} in ${shown.rounds_with_cast}/${shown.rounds_played} rounds (${pct(shown.usage_rate)}), league ${pct(shown.league_usage_rate)}. ${worthShort(mode === "worth" ? z.matterW : z.worthW, who)}.`
            : `${z.zone}: no utility from here`;
          return (
            <g key={z.zone} className={cls} data-zone={z.zone} transform={`translate(${z.u} ${z.v})`}
               role="button" tabIndex={active ? 0 : -1} aria-label={title} aria-pressed={selected === z.zone}
               onClick={() => active && onSelect(selected === z.zone ? null : z.zone)}
               onKeyDown={(e) => { if (active && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(selected === z.zone ? null : z.zone); } }}>
              <title>{title}</title>
              <circle r={r} style={{ fillOpacity: active ? strength : 1 }} />
              {active && <text y={-r - 0.008} className="zone-label">{z.zone}</text>}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
