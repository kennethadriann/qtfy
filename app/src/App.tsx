import { useEffect, useMemo, useState } from "react";
import {
  type Cell, type Circuit, type IndexTeam, type Insight, type LeagueCell, type MapMeta, type Side, type Team, type Who,
  CONF_BADGE, CONF_HELP, CONF_TEXT, FROM_HELP, claimConfidence, label, loadIndex, loadLeague, loadMaps, loadTeam,
  pct, secs, sideWord, worth, worthLong, worthShort,
} from "./data";
import { MapBoard, type Mode, summarise } from "./MapBoard";

const OWN_TEAMS = ["Cloud9", "Cloud9 GC"];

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

export default function App() {
  const index = useAsync(loadIndex, []);
  const maps = useAsync(loadMaps, []);
  const init = readHash();
  const [who, setWho] = useState<Who>(init.view === "self" ? "self" : "them");
  const [teamId, setTeamId] = useState<string | null>(init.team ?? null);
  const [circuit, setCircuit] = useState<Circuit | "">(
    init.circuit === "VCT" || init.circuit === "Game Changers" ? init.circuit : "");
  const [region, setRegion] = useState<string>(init.region ?? "");
  const [map, setMap] = useState<string | null>(init.map ?? null);
  const [side, setSide] = useState<Side>((init.side as Side) ?? "defender");
  const [mode, setMode] = useState<Mode>(init.mode === "habits" ? "habits" : "worth");
  const [agent, setAgent] = useState<string>("");
  const [ability, setAbility] = useState<string>("");
  const [zone, setZone] = useState<string | null>(null);
  const [hoveredZone, setHoveredZone] = useState<string | null>(null);
  const [pulse, setPulse] = useState(0);

  const idx = index.data;
  const teamEntry = idx?.teams.find((t) => t.team_id === teamId) ?? null;

  // Opponent mode narrows circuit -> region -> team and never lists our own teams.
  // Self-scout lists only our own teams.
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

  // Keep the selection valid. With no team chosen (first visit, or after switching view) an opponent
  // view opens on the export's featured opponent/map/side, where the top card has a real effect.
  useEffect(() => {
    if (!idx) return;
    if (who === "them" && region && !regions.some(([r]) => r === region)) { setRegion(""); return; }
    const f = idx.featured;
    if (!teamId && who === "them" && f && pool.some((x) => x.team_id === f.team_id)) {
      setTeamId(f.team_id); setMap(f.map); setSide(f.side);
      return;
    }
    const byRounds = [...pool].sort((a, b) => b.rounds - a.rounds);
    const t = pool.find((x) => x.team_id === teamId)
      ?? byRounds.find((x) => x.circuit === "VCT") ?? byRounds[0];
    if (!t) return;
    if (t.team_id !== teamId) setTeamId(t.team_id);
    if (!map || !t.maps.some((m) => m.map === map)) setMap(t.maps[0]?.map ?? null);
  }, [idx, who, pool, regions, region, teamId, map]);

  useEffect(() => {
    if (!teamId || !map) return;
    const q = new URLSearchParams({ view: who, team: teamId, map, side, mode });
    if (who === "them" && circuit) q.set("circuit", circuit);
    if (who === "them" && region) q.set("region", region);
    history.replaceState(null, "", `#${q.toString()}`);
  }, [who, teamId, map, side, mode, circuit, region]);

  const team = useAsync<Team | undefined>(() => (teamId ? loadTeam(teamId) : Promise.resolve(undefined)), [teamId]);
  const league = useAsync<Record<Side, LeagueCell[]> | undefined>(
    () => (map ? loadLeague(map) : Promise.resolve(undefined)), [map]);

  useEffect(() => { setZone(null); setHoveredZone(null); setAgent(""); setAbility(""); }, [teamId, map]);
  useEffect(() => { setZone(null); setHoveredZone(null); }, [side]);

  const meta: MapMeta | undefined = maps.data?.find((m) => m.slug === map);
  const tm = map ? team.data?.maps[map] : undefined;
  const sideCells: Cell[] = tm?.sides[side] ?? [];
  const agents = useMemo(() => [...new Set(sideCells.map((c) => c.agent))].sort(), [sideCells]);
  const abilities = useMemo(
    () => [...new Set(sideCells.filter((c) => !agent || c.agent === agent).map((c) => c.ability))].sort(),
    [sideCells, agent]);
  const cells = sideCells.filter((c) => (!agent || c.agent === agent) && (!ability || c.ability === ability));
  const zones = meta && league.data ? summarise(meta, cells, league.data[side]) : [];
  const leagueBy = new Map((league.data?.[side] ?? []).map((l) => [`${l.ability}|${l.zone}`, l]));

  const tableRows = cells
    .filter((c) => c.zone !== "ALL" && (!zone || c.zone === zone) && c.rounds_with_cast >= 5)
    .sort((a, b) => b.usage_z - a.usage_z)
    .slice(0, zone ? 50 : 12);

  if (index.error || maps.error) return <main className="shell"><p className="error">{index.error ?? maps.error}</p></main>;
  if (!idx || !meta || !teamEntry) return <main className="shell"><p className="loading">Loading scouting data…</p></main>;

  const tmEntry = teamEntry.maps.find((m) => m.map === map);
  const sideRounds = side === "attacker" ? tmEntry?.attack_rounds : tmEntry?.defense_rounds;
  const cards: Insight[] = tm?.insights?.[side]?.[who] ?? [];
  const mapName = label(meta.slug);
  const others = pool.filter((t) => !OWN_TEAMS.includes(t.team_name)).sort((a, b) => a.team_name.localeCompare(b.team_name));

  const showOnMap = (i: Insight) => {
    setAgent(i.agent); setAbility(i.ability); setZone(i.zone); setPulse((n) => n + 1);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(".board")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  return (
    <main className="shell">
      <header className="masthead">
        <div className="brand">
          <span className="wordmark">QTFY</span>
          <span className="tagline">Every team has a tell.</span>
        </div>
        <p className="corpus">
          Built from <b>{idx.evidence.series.toLocaleString()}</b> pro series and <b>{idx.evidence.rounds.toLocaleString()}</b> rounds
          (VCT Americas, Masters, Game Changers 2025–26).
        </p>
      </header>

      <nav className="controls" aria-label="Scouting filters">
        <div className="control-row" role="group" aria-label="Who are you looking at">
          <div className="toggle view-toggle" role="radiogroup" aria-label="View">
            <button role="radio" aria-checked={who === "them"} className={who === "them" ? "on" : ""}
                    onClick={() => { setWho("them"); setTeamId(null); }}>Scout an opponent</button>
            <button role="radio" aria-checked={who === "self"} className={who === "self" ? "on" : ""}
                    onClick={() => { setWho("self"); setTeamId(null); }}>Self-scout Cloud9</button>
          </div>
        </div>
        <div className="control-row" role="group" aria-label="Find a team">
          {who === "them" && (
            <>
              <div className="field">
                <span>Circuit</span>
                <div className="toggle" role="radiogroup" aria-label="Circuit">
                  {(["", "VCT", "Game Changers"] as const).map((c) => (
                    <button key={c || "all"} role="radio" aria-checked={circuit === c}
                            className={circuit === c ? "on" : ""} onClick={() => { setCircuit(c); setRegion(""); }}>
                      {c ? circuitName(c) : "All"}
                    </button>
                  ))}
                </div>
              </div>
              <label className="field">
                <span>Region</span>
                <select value={region} onChange={(e) => setRegion(e.target.value)}>
                  <option value="">All regions ({inCircuit.length} teams)</option>
                  {regions.map(([r, n]) => (
                    <option key={r} value={r}>{r === "International" ? "International events only" : r} ({n})</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="field field-team">
            <span>{who === "them" ? `Opponent (${others.length})` : "Team"}</span>
            <select value={teamId ?? ""} onChange={(e) => setTeamId(e.target.value)}>
              {(who === "them" ? others : pool).map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
            </select>
          </label>
        </div>
        <div className="control-row" role="group" aria-label="What to show">
          <label className="field">
            <span>Map</span>
            <select value={map ?? ""} onChange={(e) => setMap(e.target.value)}>
              {teamEntry.maps.map((m) => (
                <option key={m.map} value={m.map}>{label(m.map)} ({m.rounds} rounds)</option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Side</span>
            <div className="toggle" role="radiogroup" aria-label="Side">
              {(["attacker", "defender"] as Side[]).map((s) => (
                <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""}
                        onClick={() => setSide(s)}>
                  <i className="side-dot" data-side={s} aria-hidden="true" />{sideTitle(s)}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>Agent</span>
            <select value={agent} onChange={(e) => { setAgent(e.target.value); setAbility(""); setZone(null); }}>
              <option value="">All agents</option>
              {agents.map((a) => <option key={a} value={a}>{label(a)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Ability</span>
            <select value={ability} onChange={(e) => { setAbility(e.target.value); setZone(null); }}>
              <option value="">All abilities</option>
              {abilities.map((a) => <option key={a} value={a}>{label(a)}</option>)}
            </select>
          </label>
        </div>
      </nav>

      <section className="tells" aria-labelledby="tells-h" data-side={side}>
        <h1 id="tells-h">
          {who === "them"
            ? `3 things to know about ${teamEntry.team_name} on ${mapName} ${sideWord(side)}`
            : `Where ${teamEntry.team_name} is predictable on ${mapName} ${sideWord(side)}`}
        </h1>
        <p className="team-context">
          {circuitName(teamEntry.circuit)}, {teamEntry.region === "International" ? "seen only at international events" : teamEntry.region}.
          {" "}{mapName}: <b>{sideRounds ?? 0}</b> {sideWord(side)} rounds of {tmEntry?.rounds ?? 0} played there
          ({teamEntry.rounds.toLocaleString()} rounds in total). Each card counts only the rounds they played that agent.
        </p>
        {cards.length > 0 ? (
          <ol className="tell-list">
            {cards.map((i) => (
              <li key={`${i.ability}-${i.zone}`} className="tell">
                <p className="tell-habit">{i.habit}</p>
                <p className="tell-matters" data-effect={i.worth.effect}>{i.matters}</p>
                <p className="tell-action">{i.action}</p>
                <p className="tell-meta">
                  <span className={`conf conf-${i.confidence}`} title={CONF_HELP} tabIndex={0}>
                    {i.badge} {CONF_TEXT[i.confidence]}
                  </span>
                  <button className="link" onClick={() => showOnMap(i)}>Show on map</button>
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty">Nothing on {mapName} {sideWord(side)} stands out from the league with enough rounds yet. Try the other side or another map.</p>
        )}
      </section>

      <section className="workspace">
        <div className="board-col">
          <div className="board-head">
            <h2>{mapName} {sideWord(side)}</h2>
            <div className="toggle small" role="radiogroup" aria-label="Colour the map by">
              <button role="radio" aria-checked={mode === "worth"} className={mode === "worth" ? "on" : ""}
                      onClick={() => setMode("worth")}>Does it matter?</button>
              <button role="radio" aria-checked={mode === "habits"} className={mode === "habits" ? "on" : ""}
                      onClick={() => setMode("habits")}>How often</button>
            </div>
          </div>
          <MapBoard meta={meta} zones={zones} side={side} mode={mode} who={who} selected={zone} onSelect={setZone}
                    hovered={hoveredZone} onHover={setHoveredZone} pulseKey={pulse} />
          <Legend mode={mode} side={side} who={who} />
        </div>

        <div className="detail-col">
          <h2>{zone ? `Used from ${zone}` : who === "them" ? "Their strongest habits" : "Your strongest habits"}</h2>
          <p className="evidence">
            Sorted by how much more than the league they use it. {sideRounds ?? 0} {sideWord(side)} rounds on {mapName}.
            {zone && <> <button className="link" onClick={() => setZone(null)}>Show all spots</button></>}
          </p>
          {tableRows.length ? (
            <div className="table-wrap">
              <table className="cells">
                <thead>
                  <tr>
                    <th scope="col">Utility</th>
                    {!zone && <th scope="col"><abbr title={FROM_HELP}>From</abbr></th>}
                    <th scope="col" className="num">Rounds</th>
                    <th scope="col">Them vs league</th>
                    <th scope="col" className="num">When</th>
                    <th scope="col">Does it matter?</th>
                    <th scope="col"><abbr title={CONF_HELP}>Sure?</abbr></th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((c) => {
                    const l = leagueBy.get(`${c.ability}|${c.zone}`);
                    const w = worth(l?.league_impact ?? null, l?.league_impact_se ?? null);
                    const conf = claimConfidence(c.usage_edge_confidence, w, l?.league_impact_confidence ?? null, l?.league_rounds_with_cast ?? 0);
                    return (
                      <tr key={`${c.ability}|${c.zone}`} tabIndex={0}
                          className={c.zone === hoveredZone || c.zone === zone ? "row-linked" : undefined}
                          onMouseEnter={() => setHoveredZone(c.zone)} onMouseLeave={() => setHoveredZone(null)}
                          onFocus={() => setHoveredZone(c.zone)} onBlur={() => setHoveredZone(null)}
                          onClick={() => setZone(c.zone)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setZone(c.zone); } }}>
                        <th scope="row">{label(c.ability)}<small>{label(c.agent)}</small></th>
                        {!zone && <td>{c.zone}</td>}
                        <td className="num">{c.rounds_with_cast}/{c.rounds_played}</td>
                        <td>
                          <span className="vs" title={`${pct(c.usage_rate)} of their rounds on ${label(c.agent)}, league ${pct(c.league_usage_rate)}`}>
                            <b>{pct(c.usage_rate)}</b>
                            <span className="vs-bar" aria-hidden="true">
                              <span className="vs-fill" style={{ width: `${Math.min(c.usage_rate, 1) * 100}%` }} />
                              <span className="vs-tick" style={{ left: `${Math.min(c.league_usage_rate, 1) * 100}%` }} />
                            </span>
                            <small>{pct(c.league_usage_rate)}</small>
                          </span>
                        </td>
                        <td className="num" title="Typical time after barriers drop (first cast of the round)">{secs(c.median_cast_s)}</td>
                        <td className={`worth worth-${w.effect}`} title={worthLong(w)}>{worthShort(w, who)}</td>
                        <td><span className={`conf conf-${conf}`} title={CONF_HELP}>{CONF_BADGE[conf]}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">No utility with at least 5 rounds of evidence for this filter.</p>
          )}
          <p className="footnote">
            <b>Them vs league:</b> the bar is how often they use it from that spot (rounds they played the agent);
            the tick is how often other teams’ players on that agent do. <b>From</b> is where they stand when they use it;
            the data records every cast, not where it lands. <b>Does it matter?</b> is what that cast is worth
            league-wide over the next 10 seconds, compared with similar moments without it. One team’s own effect is
            too noisy to measure, so it is never claimed.
          </p>
        </div>
      </section>
    </main>
  );
}

function Legend({ mode, side, who }: { mode: Mode; side: Side; who: Who }) {
  return (
    <ul className="legend" data-side={side} aria-label="Map legend">
      {mode === "habits" ? (
        <>
          <li><i className="sw sw-tell" /> Strong habit: well above the league</li>
          <li><i className="sw sw-above" /> Above the league</li>
          <li><i className="sw sw-below" /> At or below the league</li>
          <li>Bigger circle = used in more rounds</li>
        </>
      ) : (
        <>
          <li><i className="sw sw-you" /> Good for you</li>
          <li><i className="sw sw-them" /> Good for {who === "them" ? "them" : "opponents"}</li>
          <li><i className="sw sw-none" /> No real effect</li>
          <li><i className="sw sw-unknown" /> Not enough data</li>
          <li>Bigger circle = used in more rounds; darker = bigger effect</li>
        </>
      )}
    </ul>
  );
}
