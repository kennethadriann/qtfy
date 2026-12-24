import { useMemo, useState } from "react";
import { type Cell, type HabitRounds, type Insight, type LeagueCell, type MapMeta, type PlantArea, type Side, type TeamMap, type Watch, type Who, label } from "../data";
import type { AgentBook } from "./agents";
import { Combos } from "./Combos";
import { HabitDetail } from "./HabitDetail";
import { KnowFirst } from "./KnowFirst";
import { LeagueCompare } from "./LeagueCompare";
import { Lineup } from "./Lineup";
import { MapTile } from "./MapTile";
import { buildItems, zonePositions } from "./model";
import { type Tile, boardLayout, watchFor } from "./plan";
import { drill } from "./rounds";
import { RoundsTile } from "./RoundsTile";
import { ScanTile } from "./ScanTile";
import { StackTile } from "./StackTile";
import { TrapMap } from "./TrapMap";
import { WatchThese } from "./WatchThese";

interface Props {
  meta: MapMeta;
  /** All cells for the team, map and side; agent and ability filters are applied here. */
  cells: Cell[];
  insights: Insight[];
  league: LeagueCell[];
  who: Who;
  agent: string;
  ability: string;
  book: AgentBook;
  /** Match plan: the team's map file, our own plants (scouting only) and local rounds to watch. */
  team: { id: string; name: string };
  side: Side;
  tm: TeamMap;
  ourPlants: PlantArea[] | null;
  watch: Watch | null | undefined;
  /** Local rounds behind each habit, only for this team. */
  rounds?: HabitRounds | null;
}

function showRounds() {
  const el = document.getElementById("qb-rounds");
  if (!el) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

/** The tile board. One selected habit drives every tile. */
export function Board({ meta, cells, insights, league, who, agent, ability, book, team, side, tm, ourPlants, watch, rounds }: Props) {
  const pos = useMemo(() => zonePositions(meta), [meta]);
  const items = useMemo(() => buildItems(cells, insights, league, pos, { agent, ability }), [cells, insights, league, pos, agent, ability]);
  const [selKey, setSelKey] = useState<string | null>(null);
  const found = items.findIndex((it) => it.key === selKey);
  const sel = found >= 0 ? found : 0;
  const select = (i: number) => setSelKey(items[i]?.key ?? null);
  const item = items[sel] ?? null;
  const plan = useMemo(() => watchFor(watch, team.id, meta.slug, side), [watch, team.id, meta.slug, side]);
  const d = useMemo(() => (item ? drill(rounds, meta.slug, side, item.cell, who) : null), [rounds, meta.slug, side, item, who]);
  const traps = tm.traps?.length ? tm.traps : null;
  const form = tm.form?.lineup.length ? tm.form : null;
  const scans = useMemo(() => {
    const s = (tm.scans?.[side] ?? []).filter((x) => (!agent || x.agent === agent) && (!ability || x.ability === ability));
    return s.length ? s : null;
  }, [tm.scans, side, agent, ability]);
  const stacks = side === "defender" && tm.stacks?.sites.length ? tm.stacks : null;
  const combos = rounds?.[meta.slug]?.[side]?.combos;
  const plays = combos?.length ? combos : null;
  const layout = boardLayout({
    trap: !!traps, lineup: !!form, compare: !!item, scans: !!scans, stacks: !!stacks, combos: !!plays, rounds: !!d, watch: !!plan,
  });
  const span = (t: Tile) => (layout.side === t ? "qb-s4" : `qb-s${layout.rows.find((r) => r.tile === t)?.span ?? 12}`);
  const tile = (t: Tile) => {
    if (t === "trap" && traps) return <TrapMap key={t} traps={traps} plants={who === "them" ? ourPlants : null} team={team.name} who={who} className={span(t)} />;
    if (t === "lineup" && form) return <Lineup key={t} form={form} who={who} book={book} className={span(t)} />;
    if (t === "compare" && item) return <LeagueCompare key={t} items={items} sel={sel} who={who} book={book} onSelect={select} />;
    if (t === "scans" && scans) return <ScanTile key={t} scans={scans} meta={meta} pos={pos} who={who} book={book} className={span(t)} />;
    if (t === "stacks" && stacks) return <StackTile key={t} stacks={stacks} who={who} book={book} className={span(t)} />;
    if (t === "combos" && plays) return <Combos key={t} combos={plays} who={who} book={book} className={span(t)} />;
    if (t === "rounds" && d && item) {
      const c = item.cell;
      return <RoundsTile key={`${t}|${item.key}`} d={d} title={`${label(c.agent)} ${label(c.ability)} from ${c.zone}`}
                         who={who} className={span(t)} />;
    }
    if (t === "watch" && plan) return <WatchThese key={t} plan={plan} className={span(t)} />;
    return null;
  };
  const cmp = layout.rows.find((r) => r.tile === "compare")?.span;
  return (
    <div className="qb-grid" data-tall={layout.side === null || undefined} data-cmp={cmp}>
      <section className="qb-t qb-mapt" aria-label="Map and headline habits">
        <MapTile map={meta.slug} pos={pos} items={items} sel={sel} who={who} book={book} onSelect={select} />
        <KnowFirst items={items} sel={sel} who={who} book={book} onSelect={select} />
      </section>
      <HabitDetail item={item} who={who} onRounds={d ? showRounds : undefined} />
      {layout.side && tile(layout.side)}
      {layout.rows.map((r) => tile(r.tile))}
    </div>
  );
}
