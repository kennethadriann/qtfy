import { useEffect, useState } from "react";
import {
  type Brief as BriefData, type Scorecard, CONF_HELP, CONF_TEXT, loadBriefs, loadScorecard, pct,
} from "../data";
import { type AgentBook, faceOf } from "../board/agents";
import { ConfMark } from "../ConfMark";
import { AgentFace } from "../board/AgentFace";
import {
  type SealedBrief, FLIP_MS, OUTCOME_ICON, RULE_LINE, binPoints, briefsLine, briefsState, expectLine,
  groupCalls, happenedLine, labelShares, matchLabel, outcomeText, pickBrief, sampleLine, scoreLabel, sealBrief,
  sortBriefs, tally, tallyLine, trackMarks,
} from "./model";
import { EXAMPLE_BRIEFS } from "../example/example";
import { ExampleNote } from "../example/ExampleTiles";
import "./brief.css";

interface Props {
  match: number | null;
  onMatch: (id: number) => void;
  book: AgentBook;
}

function useLoad<T>(fn: () => Promise<T>): { data?: T; error?: string; done: boolean } {
  const [state, set] = useState<{ data?: T; error?: string; done: boolean }>({ done: false });
  useEffect(() => {
    let live = true;
    fn().then((data) => live && set({ data, done: true }), (e: Error) => live && set({ error: e.message, done: true }));
    return () => { live = false; };
  }, [fn]);
  return state;
}

const reducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sealed Brief view: the brief QTFY would have written before a past Cloud9 match, then Reveal. */
export function Brief({ match, onMatch, book }: Props) {
  const briefs = useLoad(loadBriefs);
  const score = useLoad(loadScorecard);
  // Match files not on this machine (or a failed load): a made-up brief to try, clearly labelled, never an error.
  const example = briefs.done && !briefs.data;
  const list = briefs.done ? (briefs.data ?? EXAMPLE_BRIEFS) : undefined;
  const state = briefsState(list);
  const sorted = list ? sortBriefs(list) : [];
  const brief = list ? pickBrief(list, match) : null;

  useEffect(() => {
    if (brief && brief.id !== match) onMatch(brief.id);
  }, [brief, match, onMatch]);

  return (
    <>
      <div className="qb-top">
        <h1>Sealed brief</h1>
        {state === "ready" && brief && (
          <select aria-label="Match" className="qbr-pick" value={brief.id} onChange={(e) => onMatch(Number(e.target.value))}>
            {sorted.map((b) => <option key={b.id} value={b.id}>{matchLabel(b)}</option>)}
          </select>
        )}
      </div>
      <div className="qbr-grid">
        <div className="qbr-main">
          {state === "loading" && <p className="qb-msg" role="status">Loading briefs…</p>}
          {example && <ExampleNote title="Try a sealed brief: read the calls, then press Reveal" />}
          {state === "empty" && <p className="qb-t qbr-note">No past briefs yet.</p>}
          {state === "ready" && brief && <SealedMatch key={brief.id} brief={brief} book={book} />}
        </div>
        <ScorecardTile scorecard={score.data} error={score.error} />
      </div>
    </>
  );
}

/** Holds the reveal state for one match. Keyed by match id, so changing match seals it again. */
function SealedMatch({ brief, book }: { brief: BriefData; book: AgentBook }) {
  const n = brief.calls.length;
  const [open, setOpen] = useState(false);
  const [flipped, setFlipped] = useState(0);

  useEffect(() => {
    if (!open || flipped >= n) return;
    const t = setTimeout(() => setFlipped((f) => Math.min(n, f + 1)), FLIP_MS);
    return () => clearTimeout(t);
  }, [open, flipped, n]);

  const reveal = () => { setOpen(true); setFlipped(reducedMotion() ? n : Math.min(n, 1)); };
  const seal = () => { setOpen(false); setFlipped(0); };

  return (
    <BriefBody sealed={sealBrief(brief)} results={open ? brief : null} flipped={open ? flipped : 0} book={book}
               onReveal={reveal} onSeal={seal} />
  );
}

interface BodyProps {
  sealed: SealedBrief;
  /** The full brief, only once Reveal is pressed. Before that nothing about the outcome is rendered. */
  results: BriefData | null;
  /** How many calls have flipped so far. */
  flipped: number;
  book: AgentBook;
  onReveal: () => void;
  onSeal: () => void;
}

export function BriefBody({ sealed, results, flipped, book, onReveal, onSeal }: BodyProps) {
  const done = results !== null && flipped >= results.calls.length;
  return (
    <section className="qb-t qbr-brief" aria-labelledby="qbr-title">
      <div className="qbr-head">
        <div>
          <h2 id="qbr-title">What we'd have told you before this match</h2>
          <p className="qb-sub">Written from {sealed.prior_games} earlier games on this map. Nothing from this match.</p>
        </div>
        {results === null
          ? <button type="button" className="qbr-btn" onClick={onReveal}>Reveal</button>
          : <button type="button" className="qbr-btn qbr-btn-soft" onClick={onSeal}>Seal it again</button>}
      </div>
      <div className="qbr-result" aria-live="polite" aria-atomic="true">
        {done && results && (
          <>
            <p className="qbr-final">{scoreLabel(results)}</p>
            <p className="qbr-tally">{tallyLine(tally(results.calls))}</p>
          </>
        )}
      </div>
      <ul className="qbr-legend">
        <li><i className="qbr-k qbr-k-league" aria-hidden="true" />Other teams</li>
        <li><i className="qbr-k qbr-k-call" aria-hidden="true" />Our call</li>
        <li><i className="qbr-k qbr-k-real" aria-hidden="true" />What happened{results === null && " (sealed)"}</li>
        <li className="qbr-scale">Bar: share of rounds, 0 to 100%</li>
      </ul>

      {sealed.calls.length === 0 && <p className="qb-empty">No call cleared the bar for this match.</p>}
      {groupCalls(sealed.calls).map((g) => (
        <div key={g.side} className="qbr-group">
          <h3>{g.heading}</h3>
          <ul className="qbr-calls">
            {g.calls.map(({ call: c, index }) => {
              const r = results && index < flipped ? results.calls[index] : null;
              const t = trackMarks({ ...c, actual: r?.actual ?? null, outcome: r?.outcome ?? "not_tested" });
              const happened = r && happenedLine(r);
              return (
                <li key={index} className="qbr-call" data-outcome={r?.outcome}>
                  <AgentFace face={faceOf(book, c.agent, c.ability)} />
                  <div className="qbr-body">
                    <p className="qbr-text">{c.text}</p>
                    <span className="qb-conf" title={CONF_HELP}>
                      <ConfMark conf={c.confidence} /> {CONF_TEXT[c.confidence]}
                      <span className="qb-n"> · {sampleLine(c)}</span>
                    </span>
                  </div>
                  <div className="qbr-side">
                    <div className="qbr-track" aria-hidden="true">
                      <i className="qbr-mk qbr-mk-league" style={{ left: `${t.league}%` }} />
                      <i className="qbr-mk qbr-mk-call" style={{ left: `${t.forecast}%` }} />
                      {t.actual !== null && <i className="qbr-mk qbr-mk-real" style={{ left: `${t.actual}%` }} />}
                    </div>
                    <p className="qbr-expect">{expectLine(c)}</p>
                  </div>
                  {r && (
                    <p className="qbr-out" data-outcome={r.outcome}>
                      <span className="qbr-icon" aria-hidden="true">{OUTCOME_ICON[r.outcome]}</span>
                      <span>{outcomeText(r)}{happened && <small>{happened}</small>}</span>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="qbr-rule">{RULE_LINE}</p>
    </section>
  );
}

export function ScorecardTile({ scorecard, error }: { scorecard: Scorecard | undefined; error?: string }) {
  if (error) return <section className="qb-t qbr-score"><h2>How past briefs did</h2><p className="qb-msg error" role="alert">{error}</p></section>;
  if (!scorecard) return <section className="qb-t qbr-score"><h2>How past briefs did</h2><p className="qb-sub" role="status">Loading…</p></section>;
  const shares = labelShares(scorecard);
  const pts = binPoints(scorecard.bins);
  return (
    <section className="qb-t qbr-score" aria-labelledby="qbr-score-title">
      <h2 id="qbr-score-title">How past briefs did</h2>
      <p className="qb-sub">{briefsLine(scorecard)}</p>
      <ul className="qbr-labels">
        {shares.map((s) => (
          <li key={s.conf}>
            <span className="qb-conf"><ConfMark conf={s.conf} /> {s.name}</span>
            <b>{s.share === null ? "–" : pct(s.share)}</b>
            <span className="qb-n">right, of {s.tested.toLocaleString("en-US")} tested calls</span>
          </li>
        ))}
      </ul>
      {pts.length > 0 && (
        <figure className="qbr-chart">
          <svg viewBox="-12 -4 116 116" role="img"
               aria-label={`Said versus happened for ${pts.length} groups of calls. ` +
                 pts.map((p) => `Said ${pct(p.x)}, happened ${pct(p.y)}`).join("; ") + "."}>
            <rect x="0" y="0" width="100" height="100" rx="4" className="qbr-ch-bg" />
            <line x1="0" y1="100" x2="100" y2="0" className="qbr-ch-diag" />
            {pts.map((p) => <circle key={p.bin} cx={p.x * 100} cy={100 - p.y * 100} r={p.r * 100} className="qbr-ch-dot" />)}
            <text x="50" y="110" textAnchor="middle" className="qbr-ch-ax">We said</text>
            <text x="-5" y="50" textAnchor="middle" transform="rotate(-90 -5 50)" className="qbr-ch-ax">Happened</text>
          </svg>
          <figcaption className="qb-sub">Dots on the line: what we said is what happened. Bigger dots, more calls.</figcaption>
        </figure>
      )}
    </section>
  );
}
