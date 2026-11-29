import { useMemo } from "react";
import { type Cell, type LeagueCell, type MapMeta, type Side, label, minimapUrl, pct, pp, toMap, zoneLabel } from "./data";

export type Mode = "habits" | "worth";

export interface ZoneSummary {
  zone: string;
  u: number; v: number;
  top: Cell | null;           // strongest tell in the zone (highest usage z) for the current filter
  usage: number;              // share of rounds with any filtered cast from the zone (max over abilities)
  edge: number;               // usage_z of the top cell
  worth: number | null;       // league impact of the top cell's ability from this zone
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
    const [u, v] = toMap(meta, co.x, co.y);
    const list = byZone.get(zone) ?? [];
    const top = list.reduce<Cell | null>((a, c) => (!a || c.usage_z > a.usage_z ? c : a), null);
    const l = top ? lg.get(`${top.ability}|${zone}`) : undefined;
    out.push({
      zone, u, v, top,
      usage: list.reduce((m, c) => Math.max(m, c.usage_rate), 0),
      edge: top?.usage_z ?? 0,
      worth: l?.league_impact ?? null,
      worthConf: l?.league_impact_confidence ?? null,
    });
  }
  return out;
}

interface Props {
  meta: MapMeta; zones: ZoneSummary[]; side: Side; mode: Mode;
  selected: string | null; onSelect: (z: string | null) => void;
}

const R_MIN = 0.012, R_MAX = 0.05;

export function MapBoard({ meta, zones, side, mode, selected, onSelect }: Props) {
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
          else if (z.worth === null || z.worthConf === "too_few") cls += " zone-unknown";
          else cls += z.worth >= 0 ? " zone-helps" : " zone-hurts";
          if (selected === z.zone) cls += " zone-selected";
          const strength = mode === "worth" && z.worth !== null ? Math.min(Math.abs(z.worth) / 0.03, 1) : 1;
          const title = active
            ? `${z.zone}: ${label(z.top!.ability)} in ${z.top!.rounds_with_cast}/${z.top!.rounds_played} rounds (${pct(z.top!.usage_rate)}), league ${pct(z.top!.league_usage_rate)}`
              + (z.worth !== null ? `. Worth ${pp(z.worth)} league-wide.` : ".")
            : `${z.zone}: no utility from here`;
          return (
            <g key={z.zone} className={cls} transform={`translate(${z.u} ${z.v})`}
               role="button" tabIndex={active ? 0 : -1} aria-label={title} aria-pressed={selected === z.zone}
               onClick={() => active && onSelect(selected === z.zone ? null : z.zone)}
               onKeyDown={(e) => { if (active && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(selected === z.zone ? null : z.zone); } }}>
              <title>{title}</title>
              <circle r={r} style={{ fillOpacity: active ? 0.35 + 0.55 * strength : 1 }} />
              {active && <text y={-r - 0.008} className="zone-label">{z.zone}</text>}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
