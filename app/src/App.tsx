import { useEffect, useMemo, useState } from "react";
import {
  type Cell, type Circuit, type IndexTeam, type Insight, type LeagueCell, type MapMeta, type Side, type Team, type Who,
  CONF_BADGE, CONF_HELP, CONF_TEXT, FROM_HELP, claimConfidence, label, loadIndex, loadLeague, loadMaps, loadMetrics, loadTeam,
  pct, secs, sideWord, worth, worthLong, worthShort,
} from "./data";
import { MapBoard, type Mode, summarise } from "./MapBoard";
import { CalibrationChart } from "./Calibration";
import { ThemeToggle } from "./ThemeToggle";
import { useTheme } from "./theme";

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
const possessive = (name: string) => (name.endsWith("s") ? `${name}’` : `${name}’s`);
type Tone = "them" | "you" | "none";
/** Colour tone of a finding from the viewer's side. */
function toneOf(i: Insight, who: Who): Tone {
  if (i.worth.effect !== "helps" && i.worth.effect !== "hurts") return "none";
  return (i.worth.effect === "helps") === (who === "self") ? "you" : "them";
}
const ratioText = (a: number, b: number) => (b > 0 && a / b >= 1.5 ? `${(Math.round((a / b) * 10) / 10).toString()}×` : null);

export default function App() {
  const [themePref, setThemePref] = useTheme();
  const index = useAsync(loadIndex, []);
  const maps = useAsync(loadMaps, []);
  const metrics = useAsync(loadMetrics, []);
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

  if (index.error || maps.error) {
    return <div className="page"><main className="shell"><p className="state-msg error">{index.error ?? maps.error}</p></main></div>;
  }
  if (!idx || !meta || !teamEntry) {
    return <div className="page"><main className="shell"><p className="state-msg">Loading scouting data…</p></main></div>;
  }

  const tmEntry = teamEntry.maps.find((m) => m.map === map);
  const sideRounds = side === "attacker" ? tmEntry?.attack_rounds : tmEntry?.defense_rounds;
  const cards: Insight[] = tm?.insights?.[side]?.[who] ?? [];
  const lead = cards[0] ?? null;
  const rest = cards.slice(1, 3);
  const mapName = label(meta.slug);
  const others = pool.filter((t) => !OWN_TEAMS.includes(t.team_name)).sort((a, b) => a.team_name.localeCompare(b.team_name));
  const solidCount = cards.filter((c) => c.confidence === "solid").length;

  const heroLine = (() => {
    if (!lead) return `Nothing on ${mapName} ${sideWord(side)} stands out from the league with enough rounds yet.`;
    const e = lead.evidence;
    const verb = e.movement ? "starts" : "uses";
    const ratio = ratioText(e.usage_rate, e.league_usage_rate);
    const subject = who === "them" ? `Their ${label(lead.agent)}` : `Your ${label(lead.agent)}`;
    const tone = toneOf(lead, who);
    const effect = lead.worth.effect === "none" ? " It doesn’t change who wins the round."
      : lead.worth.effect === "unknown" ? ""
      : tone === "them" ? ` It pays off for them, ${lead.worth.size}.`
      : who === "self" ? ` It pays off for you, ${lead.worth.size}.` : ` It tends to cost them, ${lead.worth.size}.`;
    return `${subject} ${verb} ${label(lead.ability)} from ${lead.zone} in ${pct(e.usage_rate)} of ${who === "them" ? "their" : "your"} ${sideWord(side)} rounds on ${mapName}${ratio ? `, ${ratio} the league rate` : ""}.${effect}`;
  })();

  const spotlight = lead ? {
    zone: lead.zone,
    kicker: `${lead.zone} / ${secs(lead.evidence.median_cast_s)}`.toUpperCase(),
    title: `${label(lead.agent)} ${label(lead.ability)}`,
    value: pct(lead.evidence.usage_rate),
    sub: `league ${pct(lead.evidence.league_usage_rate)}, ${worthShort(lead.worth, who).toLowerCase()}`,
    tone: toneOf(lead, who),
  } : null;

  const showOnMap = (i: Insight) => {
    setAgent(i.agent); setAbility(i.ability); setZone(i.zone); setPulse((n) => n + 1);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(".hero-map")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  };

  const m = metrics.data;
  const near75 = m?.calibration_main.filter((b) => b.mean_pred !== null && b.mean_obs !== null)
    .sort((a, b) => Math.abs(a.mean_pred! - 0.75) - Math.abs(b.mean_pred! - 0.75))[0];

  return (
    <div className="page">
      <header className="nav">
        <div className="nav-inner">
          <a className="brand" href="#" aria-label="QTFY home">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" className="brand-dot" stroke="none" />
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3" strokeLinecap="round" />
            </svg>
            QTFY
          </a>
          <nav className="nav-links" aria-label="Mode">
            <button className={who === "them" ? "on" : ""} aria-pressed={who === "them"}
                    onClick={() => { setWho("them"); setTeamId(null); }}>Scout</button>
            <button className={who === "self" ? "on" : ""} aria-pressed={who === "self"}
                    onClick={() => { setWho("self"); setTeamId(null); }}>Self-scout Cloud9</button>
            <a href="#how">How we know</a>
          </nav>
          <ThemeToggle pref={themePref} onChange={setThemePref} />
        </div>
      </header>

      <main className="shell">
        <section className="toolbar" aria-label="Choose a team and map">
          {who === "them" && (
            <>
              <div className="field">
                <span className="field-label">Circuit</span>
                <div className="seg" role="radiogroup" aria-label="Circuit">
                  {(["", "VCT", "Game Changers"] as const).map((c) => (
                    <button key={c || "all"} role="radio" aria-checked={circuit === c} className={circuit === c ? "on" : ""}
                            onClick={() => { setCircuit(c); setRegion(""); }}>{c ? circuitName(c) : "All"}</button>
                  ))}
                </div>
              </div>
              <label className="field">
                <span className="field-label">Region</span>
                <select value={region} onChange={(e) => setRegion(e.target.value)}>
                  <option value="">All regions ({inCircuit.length})</option>
                  {regions.map(([r, n]) => <option key={r} value={r}>{r === "International" ? "International only" : r} ({n})</option>)}
                </select>
              </label>
            </>
          )}
          <label className="field field-grow">
            <span className="field-label">{who === "them" ? `Opponent (${others.length})` : "Team"}</span>
            <select value={teamId ?? ""} onChange={(e) => setTeamId(e.target.value)}>
              {(who === "them" ? others : pool).map((t) => <option key={t.team_id} value={t.team_id}>{t.team_name}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Map</span>
            <select value={map ?? ""} onChange={(e) => setMap(e.target.value)}>
              {teamEntry.maps.map((mm) => <option key={mm.map} value={mm.map}>{label(mm.map)} ({mm.rounds})</option>)}
            </select>
          </label>
        </section>

        <section className="hero">
          <div className="hero-copy">
            <nav className="crumbs mono" aria-label="Breadcrumb">
              <span>{teamEntry.team_name}</span><span aria-hidden="true">/</span>
              <span>{mapName}</span><span aria-hidden="true">/</span>
              <span className="crumb-now">{sideTitle(side)}</span>
            </nav>
            <h1>
              {who === "them"
                ? <>Every team<br />has a tell.<br /><span className="dim">Here’s {possessive(teamEntry.team_name)}.</span></>
                : <>What {teamEntry.team_name}<br /><span className="dim">gives away.</span></>}
            </h1>
            <p className="lede">{heroLine}</p>
            <div className="seg seg-lg" role="radiogroup" aria-label="Side">
              {(["attacker", "defender"] as Side[]).map((s) => (
                <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
                  {sideTitle(s)}
                </button>
              ))}
            </div>
            <dl className="stats">
              <div><dt>{sideTitle(side)} rounds</dt><dd>{sideRounds ?? 0}</dd></div>
              <div><dt>{mapName} win rate</dt><dd>{tmEntry ? pct(tmEntry.win_rate) : "–"}</dd></div>
              <div><dt>Solid findings</dt><dd>{solidCount}</dd></div>
            </dl>
            <p className="context">{circuitName(teamEntry.circuit)}, {teamEntry.region === "International" ? "international events only" : teamEntry.region}. {teamEntry.rounds.toLocaleString()} rounds in total.</p>
          </div>
          <div className="hero-map">
            <MapBoard meta={meta} zones={zones} side={side} mode={mode} who={who} selected={zone} onSelect={setZone}
                      hovered={hoveredZone} onHover={setHoveredZone} pulseKey={pulse} spotlight={spotlight} />
            <div className="map-foot">
              <ul className="legend" aria-label="Map legend">
                {mode === "worth" ? (
                  <>
                    <li><i className="sw sw-them" />Good for {who === "them" ? "them" : "opponents"}</li>
                    <li><i className="sw sw-you" />Good for you</li>
                    <li><i className="sw sw-none" />No real effect</li>
                  </>
                ) : (
                  <>
                    <li><i className="sw sw-tell" />Strong habit</li>
                    <li><i className="sw sw-above" />Above league</li>
                    <li><i className="sw sw-none" />At or below</li>
                  </>
                )}
                <li className="legend-note">Size is how often</li>
              </ul>
              <div className="seg seg-sm" role="radiogroup" aria-label="Colour the map by">
                <button role="radio" aria-checked={mode === "worth"} className={mode === "worth" ? "on" : ""} onClick={() => setMode("worth")}>Effect</button>
                <button role="radio" aria-checked={mode === "habits"} className={mode === "habits" ? "on" : ""} onClick={() => setMode("habits")}>How often</button>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="know-h" className="know">
          <h2 id="know-h" className="section-title">Three things to know.</h2>
          <p className="section-sub">Ranked by how strong the habit is and whether it changes who wins.</p>
          {lead ? (
            <div className="bento">
              <article className="tile tile-lead" data-tone={toneOf(lead, who)}>
                <div className="tile-head">
                  <div>
                    <p className="kicker mono tone-text">01 / {lead.worth.effect === "helps" || lead.worth.effect === "hurts" ? "The one that matters" : "Strongest habit"}</p>
                    <h3>{label(lead.agent)}: {label(lead.ability)} from {lead.zone}.</h3>
                  </div>
                  <span className={`pill conf-${lead.confidence}`} title={CONF_HELP} tabIndex={0}>{CONF_TEXT[lead.confidence]}</span>
                </div>
                <div className="bars">
                  <div className="bar-row"><span className="bar-name">{who === "them" ? "Them" : "You"}</span>
                    <span className="bar"><span className="bar-fill tone-bg" style={{ width: `${lead.evidence.usage_rate * 100}%` }} /></span>
                    <span className="bar-val">{pct(lead.evidence.usage_rate)}</span></div>
                  <div className="bar-row"><span className="bar-name">League</span>
                    <span className="bar"><span className="bar-fill bar-league" style={{ width: `${lead.evidence.league_usage_rate * 100}%` }} /></span>
                    <span className="bar-val dim">{pct(lead.evidence.league_usage_rate)}</span></div>
                  <p className="fine">{lead.evidence.rounds_with_cast} of the {lead.evidence.rounds_played} {sideWord(side)} rounds {who === "them" ? "they" : "you"} played {label(lead.agent)}, vs other teams’ {label(lead.agent)} players.</p>
                </div>
                {lead.evidence.median_cast_s !== null && (
                  <div className="timeline">
                    <p className="fine">When it comes, after barriers drop</p>
                    <div className="tl" role="img" aria-label={`Usually ${secs(lead.evidence.median_cast_s)} after barriers drop`}>
                      <span className="tl-track" />
                      <span className="tl-fill tone-bg" style={{ width: `${Math.min(lead.evidence.median_cast_s, 100)}%` }} />
                      <span className="tl-dot tone-bg" style={{ left: `${Math.min(lead.evidence.median_cast_s, 100)}%` }} />
                      <span className="tl-val" style={{ left: `${Math.min(lead.evidence.median_cast_s, 100)}%` }}>{secs(lead.evidence.median_cast_s)}</span>
                      <span className="tl-tick mono" style={{ left: 0 }}>0</span>
                      <span className="tl-tick tl-mid mono">50 S</span>
                      <span className="tl-tick tl-end mono">100 S</span>
                    </div>
                  </div>
                )}
                <div className="split">
                  <div><p className="fine">Does it matter?</p><p className="split-main">{lead.matters.replace(/^League-wide, this /, "").replace(/^./, (c) => c.toUpperCase())}</p></div>
                  <div><p className="fine">What to do</p><p className="split-main">{lead.action}</p></div>
                </div>
                <button className="link-btn" onClick={() => showOnMap(lead)}>Show on map</button>
              </article>

              <div className="tile-stack">
                {rest.map((i, k) => {
                  const C = 2 * Math.PI * 48;
                  return (
                    <article key={`${i.ability}-${i.zone}`} className="tile tile-ring" data-tone={toneOf(i, who)}>
                      <svg width="104" height="104" viewBox="0 0 112 112" role="img" aria-label={`${pct(i.evidence.usage_rate)} of rounds; league ${pct(i.evidence.league_usage_rate)}`}>
                        <circle cx="56" cy="56" r="48" className="ring-track" />
                        <circle cx="56" cy="56" r="48" className="ring-fill" strokeDasharray={`${C * i.evidence.usage_rate} ${C}`} transform="rotate(-90 56 56)" />
                        <circle cx="56" cy="56" r="48" className="ring-league" strokeDasharray={`2 ${C}`} strokeDashoffset={-C * i.evidence.league_usage_rate} transform="rotate(-90 56 56)" />
                        <text x="56" y="63" textAnchor="middle" className="ring-text">{pct(i.evidence.usage_rate)}</text>
                      </svg>
                      <div className="ring-body">
                        <p className="kicker mono">0{k + 2} / {label(i.agent)}</p>
                        <h3>{label(i.ability)} from {i.zone}.</h3>
                        <p className="fine">{i.evidence.rounds_with_cast} of {i.evidence.rounds_played} rounds, league {pct(i.evidence.league_usage_rate)}. {worthShort(i.worth, who)}. {i.action}</p>
                        <p className="ring-meta">
                          <span className={`conf-${i.confidence}`} title={CONF_HELP}>{CONF_BADGE[i.confidence]} {CONF_TEXT[i.confidence]}</span>
                          <button className="link-btn" onClick={() => showOnMap(i)}>Show on map</button>
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>

              <article className="tile tile-how" id="how">
                <p className="kicker mono tone-you-text">How we know</p>
                <h3>{near75 ? `When the model says ${pct(near75.mean_pred!)}, teams win ${pct(near75.mean_obs!)}.` : "Every claim is tested."}</h3>
                <p className="fine">Round win probability, tested on {m?.holdout.main.n_series ?? "–"} series it never saw.</p>
                <div className="cal">{m && <CalibrationChart bins={m.calibration_main} />}</div>
              </article>
              <div className="tile tile-numbers">
                <div><p className="big">{m?.holdout.main.roc_auc?.toFixed(2) ?? "–"}</p><p className="fine">AUC on held-out series. A simple alive-count model scores {m?.holdout.baseline.roc_auc?.toFixed(2) ?? "–"}.</p></div>
                <div><p className="big">{m ? (m.holdout.main.ece * 100).toFixed(1) : "–"}<span>%</span></p><p className="fine">Average gap between predicted and actual win rate.</p></div>
                <div><p className="big">{(idx.evidence.rounds / 1000).toFixed(1)}<span>K</span></p><p className="fine">Rounds from {idx.evidence.series} pro series, 2025–26.</p></div>
                <div><p className="big">1<span> in 10</span></p><p className="fine">Habits that measurably change who wins. The rest are labelled “no real effect”.</p></div>
              </div>
            </div>
          ) : (
            <p className="state-msg">Nothing on {mapName} {sideWord(side)} stands out from the league with enough rounds yet. Try the other side or another map.</p>
          )}
        </section>

        <section id="habits" aria-labelledby="all-h" className="habits">
          <div className="habits-head">
            <div>
              <h2 id="all-h" className="section-title">{zone ? `From ${zone}.` : "Every habit."}</h2>
              <p className="section-sub">Sorted by how far above the league {who === "them" ? "they" : "you"} are. {sideRounds ?? 0} {sideWord(side)} rounds on {mapName}.
                {zone && <> <button className="link-btn" onClick={() => setZone(null)}>Show all spots</button></>}</p>
            </div>
            <div className="habits-filters">
              <label className="field">
                <span className="field-label">Agent</span>
                <select value={agent} onChange={(e) => { setAgent(e.target.value); setAbility(""); setZone(null); }}>
                  <option value="">All agents</option>
                  {agents.map((a) => <option key={a} value={a}>{label(a)}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Ability</span>
                <select value={ability} onChange={(e) => { setAbility(e.target.value); setZone(null); }}>
                  <option value="">All abilities</option>
                  {abilities.map((a) => <option key={a} value={a}>{label(a)}</option>)}
                </select>
              </label>
            </div>
          </div>
          <div className="tile tile-table">
            {tableRows.length ? (
              <div className="table-wrap">
                <table className="cells">
                  <thead>
                    <tr>
                      <th scope="col">Utility</th>
                      {!zone && <th scope="col"><abbr title={FROM_HELP}>From</abbr></th>}
                      <th scope="col" className="col-vs">{who === "them" ? "Them" : "You"} vs league</th>
                      <th scope="col" className="num">When</th>
                      <th scope="col" className="num">Effect</th>
                      <th scope="col" className="num"><abbr title={CONF_HELP}>Sure?</abbr></th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((c) => {
                      const l = leagueBy.get(`${c.ability}|${c.zone}`);
                      const w = worth(l?.league_impact ?? null, l?.league_impact_se ?? null);
                      const conf = claimConfidence(c.usage_edge_confidence, w, l?.league_impact_confidence ?? null, l?.league_rounds_with_cast ?? 0);
                      const tone: Tone = w.effect === "helps" || w.effect === "hurts"
                        ? ((w.effect === "helps") === (who === "self") ? "you" : "them") : "none";
                      return (
                        <tr key={`${c.ability}|${c.zone}`} tabIndex={0} data-tone={tone}
                            className={c.zone === hoveredZone || c.zone === zone ? "row-linked" : undefined}
                            onMouseEnter={() => setHoveredZone(c.zone)} onMouseLeave={() => setHoveredZone(null)}
                            onFocus={() => setHoveredZone(c.zone)} onBlur={() => setHoveredZone(null)}
                            onClick={() => setZone(c.zone)}
                            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setZone(c.zone); } }}>
                          <th scope="row"><b>{label(c.ability)}</b> <span className="dim">{label(c.agent)}</span></th>
                          {!zone && <td>{c.zone}</td>}
                          <td className="col-vs">
                            <span className="vs" title={`${pct(c.usage_rate)} of rounds on ${label(c.agent)}; league ${pct(c.league_usage_rate)}`}>
                              <span className="vs-bar"><span className="vs-fill tone-bg" style={{ width: `${Math.min(c.usage_rate, 1) * 100}%` }} />
                                <span className="vs-tick" style={{ left: `${Math.min(c.league_usage_rate, 1) * 100}%` }} /></span>
                              <b>{pct(c.usage_rate)}</b><span className="mono dim">{c.rounds_with_cast}/{c.rounds_played}</span>
                            </span>
                          </td>
                          <td className="num dim">{secs(c.median_cast_s)}</td>
                          <td className="num effect" title={worthLong(w)}>{worthShort(w, who)}</td>
                          <td className="num"><span title={CONF_HELP}>{CONF_BADGE[conf]}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="state-msg">No utility with at least 5 rounds of evidence for this filter. Try All agents.</p>}
          </div>
          <p className="footnote">Bars count only rounds {who === "them" ? "they" : "you"} played that agent; the tick is the league. From is where they stand when they cast: the data records every cast, not where it lands. Effect is the league-wide change in round win odds over the next 10 seconds against similar moments without the cast. One team’s own effect is too noisy to measure, so it is never claimed.</p>
        </section>

        <footer className="foot">
          <span>Built from {idx.evidence.series.toLocaleString()} pro series and {idx.evidence.rounds.toLocaleString()} rounds. VCT Americas, Masters, Game Changers 2025–26.</span>
          <span>Aggregates only. GRID data is not redistributed.</span>
        </footer>
      </main>
    </div>
  );
}
