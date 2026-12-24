import { useEffect, useState } from "react";
import { ScorecardTile } from "../brief/Brief";
import { type Index, type Metrics, type Scorecard, loadScorecard, pct } from "../data";
import "./method.css";

/** Failed tests and what changed because of them. Numbers are documented in docs/METHODOLOGY.md. */
const LESSONS: { found: string; did: string }[] = [
  {
    found: "Our first “sure” label was overconfident. Those habits showed up in 36% of rounds in older games and only 23% in newer ones.",
    did: "Labels now come from forecasts tested on later matches.",
  },
  {
    found: "We missed most traps, because we only counted utility after barriers drop. 89% of defensive Trapwires go down before that.",
    did: "Set-ups now count from the buy phase.",
  },
  {
    found: "“They leave this site open” is mostly the map. Naming the site every team leaves lighter works just as well.",
    did: "The trap tile says when a gap is normal for the map.",
  },
  {
    found: "One team's utility rarely wins more rounds than the same utility from another team. The difference is mostly noise.",
    did: "We say what a cast is worth across all teams, never that “their” version is special.",
  },
];

export function Method({ metrics, index }: { metrics: Metrics | undefined; index: Index }) {
  const [score, setScore] = useState<{ data?: Scorecard; error?: string }>({});
  useEffect(() => {
    let live = true;
    loadScorecard().then((data) => live && setScore({ data }), (e: Error) => live && setScore({ error: e.message }));
    return () => { live = false; };
  }, []);
  const near75 = metrics?.calibration_main.filter((b) => b.mean_pred !== null && b.mean_obs !== null)
    .sort((a, b) => Math.abs(a.mean_pred! - 0.75) - Math.abs(b.mean_pred! - 0.75))[0];
  return (
    <div className="qbm-grid">
      <section className="qb-t qbm-steps" aria-labelledby="qbm-test">
        <h2 id="qbm-test">How a call is tested</h2>
        <ol>
          <li><strong>Look only at earlier games.</strong> For every past match we rebuild what we knew the day before.</li>
          <li><strong>Make the call.</strong> How often the team should do it, next to how often other teams do.</li>
          <li><strong>Open the match.</strong> The call is right if the match landed closer to our number than to the other teams' number.</li>
        </ol>
        <p className="qb-sub">Calls for agents a team did not field are counted as not tested. They are never dropped quietly.</p>
      </section>
      <ScorecardTile scorecard={score.data} error={score.error} />
      <section className="qb-t qbm-wrong" aria-labelledby="qbm-wrong">
        <h2 id="qbm-wrong">What our own tests proved wrong</h2>
        <ul>
          {LESSONS.map((l) => <li key={l.did}><p>{l.found}</p><p><strong>{l.did}</strong></p></li>)}
        </ul>
      </section>
      <section className="qb-t qbm-model" aria-labelledby="qbm-model">
        <h2 id="qbm-model">What a round is worth</h2>
        <p>
          {near75
            ? `When the round model says ${pct(near75.mean_pred!)}, teams win ${pct(near75.mean_obs!)}.`
            : "The round model gives a team's chance to win from players alive, weapons, time and the spike."}
          {metrics && ` It was tested on ${metrics.holdout.main.n_series} series it never saw.`}
        </p>
        <p>We compare that chance 10 seconds after a cast with similar moments without one. The difference is what the cast is worth.</p>
        <p className="qb-sub">
          {index.evidence.rounds.toLocaleString("en-US")} rounds from {index.evidence.series.toLocaleString("en-US")} pro series, 2025 to 2026.
          The data shows where a player stood when casting, not where the ability landed.
        </p>
      </section>
    </div>
  );
}
