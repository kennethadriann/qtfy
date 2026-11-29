import { useEffect, useMemo, useState } from "react";
import {
  type Cell, type Circuit, type IndexTeam, type LeagueCell, type MapMeta, type Side, type Team,
  CONF_TEXT, EDGE_TEXT, label, secs, loadIndex, loadLeague, loadMaps, loadTeam, pct, pp, sideWord,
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

export default function App() {
  const index = useAsync(loadIndex, []);
  const maps = useAsync(loadMaps, []);
  const init = readHash();
  const [teamId, setTeamId] = useState<string | null>(init.team ?? null);
  const [circuit, setCircuit] = useState<Circuit | "">(
    init.circuit === "VCT" || init.circuit === "Game Changers" ? init.circuit : "");
  const [region, setRegion] = useState<string>(init.region ?? "");
  const [map, setMap] = useState<string | null>(init.map ?? null);
  const [side, setSide] = useState<Side>((init.side as Side) ?? "defender");
  const [mode, setMode] = useState<Mode>(init.mode === "worth" ? "worth" : "habits");
  const [agent, setAgent] = useState<string>("");
  const [ability, setAbility] = useState<string>("");
  const [zone, setZone] = useState<string | null>(null);

  const idx = index.data;
  const teamEntry = idx?.teams.find((t) => t.team_id === teamId) ?? null;

  // Team narrowing: circuit -> region -> team. Regions offered are those present in the chosen circuit.
  const inCircuit = useMemo(
    () => (idx?.teams ?? []).filter((t) => !circuit || t.circuit === circuit), [idx, circuit]);
  const regions = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of inCircuit) n.set(t.region, (n.get(t.region) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => (a[0] === "International" ? 1 : b[0] === "International" ? -1 : a[0].localeCompare(b[0])));
  }, [inCircuit]);
  const pool: IndexTeam[] = useMemo(
    () => inCircuit.filter((t) => !region || t.region === region), [inCircuit, region]);

  // keep the selection valid: a region from another circuit is dropped; a team outside the
  // filters is replaced by our own team in the pool, else the team with most rounds.
  useEffect(() => {
    if (!idx) return;
    if (region && !regions.some(([r]) => r === region)) { setRegion(""); return; }
    const t = pool.find((x) => x.team_id === teamId)
      ?? pool.find((x) => OWN_TEAMS.includes(x.team_name)) ?? pool[0];
    if (!t) return;
    if (t.team_id !== teamId) setTeamId(t.team_id);
    if (!map || !t.maps.some((m) => m.map === map)) setMap(t.maps[0]?.map ?? null);
  }, [idx, pool, regions, region, teamId, map]);

  useEffect(() => {
    if (!teamId || !map) return;
    const q = new URLSearchParams({ team: teamId, map, side, mode });
    if (circuit) q.set("circuit", circuit);
    if (region) q.set("region", region);
    history.replaceState(null, "", `#${q.toString()}`);
  }, [teamId, map, side, mode, circuit, region]);

  const team = useAsync<Team | undefined>(() => (teamId ? loadTeam(teamId) : Promise.resolve(undefined)), [teamId]);
  const league = useAsync<Record<Side, LeagueCell[]> | undefined>(
    () => (map ? loadLeague(map) : Promise.resolve(undefined)), [map]);

  useEffect(() => { setZone(null); setAgent(""); setAbility(""); }, [teamId, map]);
  useEffect(() => { setZone(null); }, [side, agent, ability]);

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

  const sideRounds = teamEntry?.maps.find((m) => m.map === map);
  const roundsOnSide = side === "attacker" ? sideRounds?.attack_rounds : sideRounds?.defense_rounds;

  if (index.error || maps.error) return <main className="shell"><p className="error">{index.error ?? maps.error}</p></main>;
  if (!idx || !meta || !teamEntry) return <main className="shell"><p className="loading">Loading scouting data…</p></main>;

  const own = pool.filter((t) => OWN_TEAMS.includes(t.team_name));
  const others = pool.filter((t) => !OWN_TEAMS.includes(t.team_name))
    .sort((a, b) => a.team_name.localeCompare(b.team_name));
  const circuitName = (c: Circuit) => (c === "VCT" ? "Main VCT" : "Game Changers");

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
        <div className="control-row" role="group" aria-label="Find a team">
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
          <label className="field field-team">
            <span>Team</span>
            <select value={teamId ?? ""} onChange={(e) => setTeamId(e.target.value)}>
              {own.length > 0 && (
                <optgroup label="Self-scout">
                  {own.map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
                </optgroup>
              )}
              <optgroup label={`Opponents (${others.length})`}>
                {others.map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
              </optgroup>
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
              <button key={s} role="radio" aria-checked={side === s} data-side={s}
                      className={side === s ? "on" : ""} onClick={() => setSide(s)}>
                {s === "attacker" ? "Attack" : "Defense"}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span>Agent</span>
          <select value={agent} onChange={(e) => { setAgent(e.target.value); setAbility(""); }}>
            <option value="">All agents</option>
            {agents.map((a) => <option key={a} value={a}>{label(a)}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Ability</span>
          <select value={ability} onChange={(e) => setAbility(e.target.value)}>
            <option value="">All abilities</option>
            {abilities.map((a) => <option key={a} value={a}>{label(a)}</option>)}
          </select>
        </label>
        </div>
      </nav>

      <section className="tells" aria-labelledby="tells-h">
        <h1 id="tells-h">3 things to know about {teamEntry.team_name} on {label(meta.slug)}</h1>
        <p className="team-context">
          {circuitName(teamEntry.circuit)}, {teamEntry.region === "International" ? "seen only at international events" : teamEntry.region}.
          {" "}{teamEntry.rounds.toLocaleString()} rounds across {teamEntry.events.length} {teamEntry.events.length === 1 ? "event" : "events"}.
        </p>
        {tm && tm.insights.length > 0 ? (
          <ol className="tell-list">
            {tm.insights.map((i) => (
              <li key={`${i.side}-${i.ability}-${i.zone}`} className="tell" data-side={i.side}>
                <p className="tell-text">{i.text}</p>
                <p className="tell-advice">{i.advice}</p>
                <p className="tell-meta">
                  <span className={`conf conf-${i.confidence}`}>{i.badge} {CONF_TEXT[i.confidence]}</span>
                  <button className="link" onClick={() => { setSide(i.side); setAgent(i.agent); setAbility(i.ability); }}>
                    Show on map
                  </button>
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty">No habit on this map stands out from the league with enough rounds yet. Try another map.</p>
        )}
      </section>

      <section className="workspace">
        <div className="board-col">
          <div className="board-head">
            <h2>{label(meta.slug)} {sideWord(side)}</h2>
            <div className="toggle small" role="radiogroup" aria-label="Colour the map by">
              <button role="radio" aria-checked={mode === "habits"} className={mode === "habits" ? "on" : ""}
                      onClick={() => setMode("habits")}>Their habits</button>
              <button role="radio" aria-checked={mode === "worth"} className={mode === "worth" ? "on" : ""}
                      onClick={() => setMode("worth")}>What it’s worth</button>
            </div>
          </div>
          <MapBoard meta={meta} zones={zones} side={side} mode={mode} selected={zone} onSelect={setZone} />
          <Legend mode={mode} side={side} />
        </div>

        <div className="detail-col">
          <h2>{zone ? `From ${zone}` : "Strongest habits"}</h2>
          <p className="evidence">
            {roundsOnSide ?? 0} {sideWord(side)} rounds of {teamEntry.team_name} on {label(meta.slug)}.
            {zone && <> <button className="link" onClick={() => setZone(null)}>Show all zones</button></>}
          </p>
          {tableRows.length ? (
            <div className="table-wrap">
            <table className="cells">
              <thead>
                <tr>
                  <th scope="col">Utility</th>
                  {!zone && <th scope="col">From</th>}
                  <th scope="col" className="num">Rounds</th>
                  <th scope="col" className="num">Them</th>
                  <th scope="col" className="num">League</th>
                  <th scope="col" className="num">When</th>
                  <th scope="col" className="num">Worth</th>
                  <th scope="col">Versus league</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((c) => {
                  const l = leagueBy.get(`${c.ability}|${c.zone}`);
                  const worthOk = l && l.league_impact !== null && l.league_impact_confidence !== "too_few";
                  return (
                    <tr key={`${c.ability}|${c.zone}`} className={c.usage_rate > c.league_usage_rate ? "above" : ""}>
                      <th scope="row">{label(c.ability)}<small>{label(c.agent)}</small></th>
                      {!zone && <td>{c.zone}</td>}
                      <td className="num">{c.rounds_with_cast}/{c.rounds_played}</td>
                      <td className="num strong"><span className="mark">{pct(c.usage_rate)}</span></td>
                      <td className="num">{pct(c.league_usage_rate)}</td>
                      <td className="num" title="Median seconds after barriers drop, first cast of the round">{secs(c.median_cast_s)}</td>
                      <td className={`num ${l?.league_impact_confidence === "solid" ? "strong" : "muted"}`}
                          title={l ? `${l.league_rounds_with_cast} cast-rounds league-wide. ${l.league_impact_confidence === "solid" ? "Clearly different from zero." : "Could be zero: not enough evidence to call it."}` : ""}>
                        {worthOk ? pp(l!.league_impact!) : "–"}
                      </td>
                      <td><span className={`conf conf-${c.usage_edge_confidence}`}>{EDGE_TEXT[c.usage_edge_confidence]}</span></td>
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
            <b>Them</b> is the share of rounds this team used the utility from that spot, counting only rounds they had the agent.
            <b> From</b> is where the player stood when casting: the data records every cast, but not where smokes,
            flashes or teleports land. <b>When</b> is the typical time after barriers drop.
            <b> Worth</b> is how much, league-wide, that cast moves round win probability in the next 10 seconds compared with
            similar moments without it; bold values are clearly different from zero, grey ones could be zero.
            Single-team impact is too noisy to trust, so it is not shown as a claim.
          </p>
        </div>
      </section>
    </main>
  );
}

function Legend({ mode, side }: { mode: Mode; side: Side }) {
  return (
    <ul className="legend" data-side={side} aria-label="Map legend">
      {mode === "habits" ? (
        <>
          <li><i className="sw sw-tell" /> A tell: well above the league, solid</li>
          <li><i className="sw sw-above" /> Above the league</li>
          <li><i className="sw sw-below" /> At or below the league</li>
          <li>Bigger circle = used in more rounds</li>
        </>
      ) : (
        <>
          <li><i className="sw sw-helps" /> Helps the caster’s team</li>
          <li><i className="sw sw-hurts" /> Hurts the caster’s team</li>
          <li><i className="sw sw-unknown" /> Not enough league data</li>
          <li>Darker = bigger effect</li>
        </>
      )}
    </ul>
  );
}
