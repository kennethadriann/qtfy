import { useState } from "react";
import type { Who } from "../data";
import { dateLabel } from "../brief/model";
import type { Band, Drill, GameRounds } from "./rounds";

/** Games shown before "Show all". */
const FIRST_GAMES = 3;

const result = ([us, them]: [number, number]) => `${us > them ? "won" : us < them ? "lost" : "drew"} ${us}-${them}`;
const gameTitle = (g: GameRounds) => `vs ${g.opponent}, ${dateLabel(g.played)}, ${result(g.score)}`;

function Mark({ won }: { won: boolean }) {
  return (
    <span className="qb-mark" data-won={won}>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        {won ? <path d="M2 6.5 5 9.5 10 3" /> : <path d="M3 3 9 9M9 3 3 9" />}
      </svg>
      <span className="qb-vh">{won ? "Won" : "Lost"}</span>
    </span>
  );
}

interface Props { d: Drill; title: string; who: Who; className: string }

/** Every round behind the selected habit, game by game, with a filter by time in the round. */
export function RoundsTile({ d, title, who, className }: Props) {
  const [band, setBand] = useState<Band | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const bands = d.bands.filter((b) => b.n > 0);
  const top = Math.max(1, ...bands.map((b) => b.n));
  const games = d.games
    .map((g) => ({ g, used: band ? g.used.filter((r) => r.band === band) : g.used }))
    .filter((x) => !band || x.used.length > 0);
  const shown = all ? games : games.slice(0, FIRST_GAMES);
  return (
    <section className={`qb-t qb-rounds ${className}`} id="qb-rounds" tabIndex={-1} aria-labelledby="qb-rounds-h">
      <h2 id="qb-rounds-h">{who === "self" ? "Every round you did it" : "Every round they did it"}</h2>
      <p className="qb-habit">{title}</p>
      <p>{d.used} of {d.fielded} rounds. Won {d.won} of those {d.used}. Times are the round timer. Pick a round to see where it is in the map.</p>
      {bands.length > 0 && (
        <div className="qb-bands" role="group" aria-label="When in the round">
          {bands.map((b) => (
            <button key={b.id} type="button" aria-pressed={band === b.id}
                    onClick={() => { setBand(band === b.id ? null : b.id); setOpen(null); }}>
              <span className="qb-bandtop"><span>{b.text}</span><b>{b.n}</b></span>
              <span className="qb-bandbar" aria-hidden="true"><i style={{ width: `${(b.n / top) * 100}%` }} /></span>
            </button>
          ))}
        </div>
      )}
      <ul className="qb-games">
        {shown.map(({ g, used }) => {
          const hit = used.find((r) => `${g.key}|${r.round}` === open);
          return (
            <li key={g.key}>
              <h3>{gameTitle(g)}</h3>
              <small>{g.used.length} of {g.fielded} rounds</small>
              {used.length ? (
                <div className="qb-chips">
                  {used.map((r) => {
                    const id = `${g.key}|${r.round}`;
                    return (
                      <button key={r.round} type="button" className="qb-chip" aria-expanded={open === id}
                              onClick={() => setOpen(open === id ? null : id)}>
                        <strong>Round {r.round}</strong>
                        <span className="qb-chipclock">{r.clock}</span>
                        <Mark won={r.won} />
                      </button>
                    );
                  })}
                </div>
              ) : <p className="qb-sub">Not used</p>}
              <p className="qb-rdetail" aria-live="polite">{hit?.detail ?? ""}</p>
            </li>
          );
        })}
      </ul>
      {games.length > FIRST_GAMES && (
        <button type="button" className="qb-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${games.length} games`}
        </button>
      )}
    </section>
  );
}
