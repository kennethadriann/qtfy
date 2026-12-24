import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type Cell, type Circuit, type IndexTeam, type LeagueCell, type MapMeta, type Side, type Team, type Who,
  type HabitRounds, label, loadIndex, loadLeague, loadMaps, loadMetrics, loadRounds, loadTeam, loadWatch,
} from "./data";
import { useAgents } from "./board/agents";
import { Board } from "./board/Board";
import { Method } from "./board/Method";
import { openOn, ownTeamName } from "./board/plan";
import "./board/board.css";
import { Brief } from "./brief/Brief";
import { ExampleTiles } from "./example/ExampleTiles";
import { showExamples } from "./example/example";

const OWN_TEAMS = ["Cloud9", "Cloud9 GC"];
type View = Who | "method" | "brief";
const VIEWS: readonly View[] = ["them", "brief", "self", "method"];

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: string } {
  const [state, set] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let live = true;
    set((s) => ({ data: s.data }));
    fn().then((data) => live && set({ data }), (e: Error) => live && set({ error: e.message }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

function readHash(): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
}

const circuitName = (c: Circuit) => (c === "VCT" ? "Main VCT" : "Game Changers");
const sideTitle = (s: Side) => (s === "attacker" ? "Attack" : "Defense");

function Shell({ children, view, onView, evidence }: {
  children: ReactNode; view: View; onView: (v: View) => void; evidence?: string;
}) {
  return (
    <div className="qb">
      <div className="qb-inner">
        <header className="qb-head">
          <a className="qb-brand" href="#" aria-label="QTFY home">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path fill="#121514" d="M2 9 9 2h21v15.5L22.6 10H10v12h7l8 8H2z" /><path fill="#f4663a" d="M18 16h5l7 7v7z" />
            </svg>
            QTFY
          </a>
          <nav className="qb-nav" aria-label="View">
            {([["them", "Scout"], ["brief", "Sealed brief"], ["self", "Self-scout"], ["method", "Method"]] as const).map(([v, name]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)}>{name}</button>
            ))}
          </nav>
          {evidence && <small className="qb-ev">{evidence}</small>}
        </header>
        {children}
      </div>
    </div>
  );
}

export default function App() {
  const index = useAsync(loadIndex, []);
  const maps = useAsync(loadMaps, []);
  const metrics = useAsync(loadMetrics, []);
  const book = useAgents();
  const init = readHash();
  const [view, setView] = useState<View>(VIEWS.find((v) => v === init.view) ?? "them");
  const [match, setMatch] = useState<number | null>(
    init.match && Number.isInteger(Number(init.match)) ? Number(init.match) : null);
  // Kept while Method or the sealed brief is open, so coming back finds the same team.
  const [who, setWho] = useState<Who>(init.view === "self" ? "self" : "them");
  const [teamId, setTeamId] = useState<string | null>(init.team ?? null);
  const [circuit, setCircuit] = useState<Circuit | "">(
    init.circuit === "VCT" || init.circuit === "Game Changers" ? init.circuit : "");
  const [region, setRegion] = useState<string>(init.region ?? "");
  const [map, setMap] = useState<string | null>(init.map ?? null);
  const [side, setSide] = useState<Side>(init.side === "attacker" ? "attacker" : "defender");
  const [agent, setAgent] = useState<string>("");
  const [ability, setAbility] = useState<string>("");

  const idx = index.data;
  const teamEntry = idx?.teams.find((t) => t.team_id === teamId) ?? null;

  // Opponent mode narrows circuit -> region -> team and never lists our own teams. Self-scout lists only ours.
  const inCircuit = useMemo(
    () => (idx?.teams ?? []).filter((t) => !OWN_TEAMS.includes(t.team_name) && (!circuit || t.circuit === circuit)),
    [idx, circuit]);
  const regions = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of inCircuit) n.set(t.region, (n.get(t.region) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => (a[0] === "International" ? 1 : b[0] === "International" ? -1 : a[0].localeCompare(b[0])));
  }, [inCircuit]);
  const pool: IndexTeam[] = useMemo(() => {
    if (!idx) return [];
    if (who === "self") return idx.teams.filter((t) => OWN_TEAMS.includes(t.team_name));
    return inCircuit.filter((t) => !region || t.region === region);
  }, [idx, who, inCircuit, region]);

  // Keep the selection valid. With no team chosen, an opponent view opens on the export's featured view.
  useEffect(() => {
    if (!idx) return;
    if (who === "them" && region && !regions.some(([r]) => r === region)) { setRegion(""); return; }
    const f = idx.featured;
    if (!teamId && who === "them" && f && pool.some((x) => x.team_id === f.team_id)) {
      setTeamId(f.team_id); setMap(f.map); setSide(f.side);
      return;
    }
    const byRounds = [...pool].sort((a, b) => b.rounds - a.rounds);
    const t = pool.find((x) => x.team_id === teamId) ?? byRounds.find((x) => x.circuit === "VCT") ?? byRounds[0];
    if (!t) return;
    if (t.team_id !== teamId || !t.maps.some((m) => m.map === map)) {
      const to = openOn(t.maps, map, side);
      setTeamId(t.team_id); setMap(to.map); setSide(to.side);
    }
  }, [idx, who, pool, regions, region, teamId, map, side]);

  useEffect(() => {
    if (view === "method") { history.replaceState(null, "", "#view=method"); return; }
    if (view === "brief") {
      history.replaceState(null, "", match === null ? "#view=brief" : `#view=brief&match=${match}`);
      return;
    }
    if (!teamId || !map) return;
    const q = new URLSearchParams({ view, team: teamId, map, side });
    if (who === "them" && circuit) q.set("circuit", circuit);
    if (who === "them" && region) q.set("region", region);
    history.replaceState(null, "", `#${q.toString()}`);
  }, [view, who, teamId, map, side, circuit, region, match]);

  const team = useAsync<Team | undefined>(() => (teamId ? loadTeam(teamId) : Promise.resolve(undefined)), [teamId]);
  // Scouting: our own team in the same circuit, for our plants next to their traps.
  const ownId = who === "them" && teamEntry
    ? idx?.teams.find((t) => t.team_name === ownTeamName(teamEntry.circuit))?.team_id ?? null : null;
  const own = useAsync<Team | undefined>(() => (ownId ? loadTeam(ownId) : Promise.resolve(undefined)), [ownId]);
  const watch = useAsync(loadWatch, []);
  const rounds = useAsync<{ teamId: string; data: HabitRounds | null } | undefined>(
    () => (teamId ? loadRounds(teamId).then((data) => ({ teamId, data })) : Promise.resolve(undefined)), [teamId]);
  const league = useAsync<{ map: string; cells: Record<Side, LeagueCell[]> } | undefined>(
    () => (map ? loadLeague(map).then((cells) => ({ map, cells })) : Promise.resolve(undefined)), [map]);

  const meta: MapMeta | undefined = maps.data?.find((m) => m.slug === map);
  const teamReady = team.data?.team_id === teamId;
  const tm = map && teamReady ? team.data?.maps[map] : undefined;
  const ourPlants = (map && ownId && own.data?.team_id === ownId ? own.data.maps[map]?.plants : undefined) ?? null;
  const sideCells: Cell[] = useMemo(() => tm?.sides[side] ?? [], [tm, side]);
  const agents = useMemo(() => [...new Set(sideCells.map((c) => c.agent))].sort(), [sideCells]);
  // Filters that no longer apply (new team, map or side) fall back to "all" instead of emptying the board.
  const agentOn = agents.includes(agent) ? agent : "";
  const abilities = useMemo(
    () => [...new Set(sideCells.filter((c) => !agentOn || c.agent === agentOn).map((c) => c.ability))].sort(),
    [sideCells, agentOn]);
  const abilityOn = abilities.includes(ability) ? ability : "";

  // Choosing a team or map opens on a side (and, for a team, a map) with habits to show. The side buttons always do as told.
  const open = (id: string, m: string | null, stay: boolean) => {
    const to = openOn(idx?.teams.find((t) => t.team_id === id)?.maps ?? [], m, side, stay);
    setTeamId(id); setMap(to.map); setSide(to.side); setAgent(""); setAbility("");
  };
  const changeView = (v: View) => {
    if (v === view) return;
    if ((v === "them" || v === "self") && v !== who) { setTeamId(null); setWho(v); }
    setView(v);
  };
  const evidence = idx ? `${idx.evidence.rounds.toLocaleString()} pro rounds, 2025 to 2026` : undefined;

  if (view === "brief") {
    return (
      <Shell view={view} onView={changeView} evidence={evidence}>
        <Brief match={match} onMatch={setMatch} book={book} />
        <footer className="qb-foot"><span>Aggregates only. GRID data is not redistributed.</span></footer>
      </Shell>
    );
  }
  if (index.error || maps.error) {
    return <Shell view={view} onView={changeView}><p className="qb-msg error" role="alert">{index.error ?? maps.error}</p></Shell>;
  }
  if (view === "method") {
    if (!idx) return <Shell view={view} onView={changeView}><p className="qb-msg" role="status">Loading…</p></Shell>;
    return (
      <Shell view={view} onView={changeView} evidence={evidence}>
        <div className="qb-top"><h1>How we know</h1></div>
        {metrics.error && <p className="qb-msg error" role="alert">{metrics.error}</p>}
        <Method metrics={metrics.data} index={idx} />
      </Shell>
    );
  }
  if (idx && pool.length === 0) {
    return <Shell view={view} onView={changeView} evidence={evidence}><p className="qb-msg">No teams match this circuit and region.</p></Shell>;
  }
  if (!idx || !meta || !teamEntry) {
    return <Shell view={view} onView={changeView} evidence={evidence}><p className="qb-msg" role="status">Loading scouting data…</p></Shell>;
  }

  const others = pool.filter((t) => !OWN_TEAMS.includes(t.team_name)).sort((a, b) => a.team_name.localeCompare(b.team_name));
  const teams = who === "them" ? others : pool;
  const leagueReady = league.data?.map === map;
  const teamRounds = rounds.data?.teamId === teamId ? rounds.data.data : null;
  const loadError = team.error ?? league.error;

  return (
    <Shell view={view} onView={changeView} evidence={evidence}>
      <div className="qb-top">
        <h1>{teamEntry.team_name} on {label(meta.slug)}</h1>
        <select aria-label={who === "them" ? `Opponent (${teams.length})` : "Team"} value={teamId ?? ""} onChange={(e) => open(e.target.value, map, false)}>
          {teams.map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
        </select>
        <select aria-label="Map" value={map ?? ""} onChange={(e) => open(teamEntry.team_id, e.target.value, true)}>
          {teamEntry.maps.map((mm) => <option key={mm.map} value={mm.map}>{label(mm.map)} ({mm.rounds})</option>)}
        </select>
        <div className="qb-seg" role="radiogroup" aria-label="Side">
          {(["attacker", "defender"] as Side[]).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={side === s} onClick={() => setSide(s)}>{sideTitle(s)}</button>
          ))}
        </div>
        <button type="button" className="qb-print" onClick={() => window.print()}>Print</button>
      </div>
      <div className="qb-filters" aria-label="Filters" role="group">
        {who === "them" && (
          <>
            <div className="qb-seg" role="radiogroup" aria-label="Circuit">
              {(["", "VCT", "Game Changers"] as const).map((c) => (
                <button key={c || "all"} type="button" role="radio" aria-checked={circuit === c}
                        onClick={() => { setCircuit(c); setRegion(""); }}>{c ? circuitName(c) : "All"}</button>
              ))}
            </div>
            <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="">All regions ({inCircuit.length})</option>
              {regions.map(([r, n]) => <option key={r} value={r}>{r === "International" ? "International only" : r} ({n})</option>)}
            </select>
          </>
        )}
        <select aria-label="Agent" value={agentOn} onChange={(e) => { setAgent(e.target.value); setAbility(""); }}>
          <option value="">All agents</option>
          {agents.map((a) => <option key={a} value={a}>{label(a)}</option>)}
        </select>
        <select aria-label="Ability" value={abilityOn} onChange={(e) => setAbility(e.target.value)}>
          <option value="">All abilities</option>
          {abilities.map((a) => <option key={a} value={a}>{label(a)}</option>)}
        </select>
      </div>

      {loadError ? <p className="qb-msg error" role="alert">{loadError}</p>
        : !teamReady || !leagueReady ? <p className="qb-msg" role="status">Loading {teamEntry.team_name} on {label(meta.slug)}…</p>
        : !tm ? <p className="qb-msg">No rounds for {teamEntry.team_name} on {label(meta.slug)} yet. Try another map.</p>
        : (
          <Board key={`${teamId}|${map}|${side}|${who}`} meta={meta} cells={sideCells}
                 insights={tm.insights?.[side]?.[who] ?? []} league={league.data!.cells[side] ?? []}
                 who={who} agent={agentOn} ability={abilityOn} book={book}
                 team={{ id: teamEntry.team_id, name: teamEntry.team_name }} side={side} tm={tm}
                 ourPlants={ourPlants} watch={watch.data} rounds={teamRounds} />
        )}

      {showExamples(watch.data, rounds.data, teamId) && teamReady && leagueReady && tm && <ExampleTiles book={book} who={who} />}

      <footer className="qb-foot">
        <span>{circuitName(teamEntry.circuit)}, {teamEntry.region === "International" ? "international events only" : teamEntry.region}. {teamEntry.rounds.toLocaleString()} rounds for this team.</span>
        <span>Aggregates only. GRID data is not redistributed.</span>
      </footer>
    </Shell>
  );
}
