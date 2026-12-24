import { type Who, label, pct } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { type Item, toneOf } from "./model";

interface Props { items: Item[]; sel: number; who: Who; book: AgentBook; onSelect: (i: number) => void }

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/** Each habit's usage against the league rate, tallest first. */
export function LeagueCompare({ items, sel, who, book, onSelect }: Props) {
  const by = items.map((it, i) => ({ it, i })).sort((a, b) => b.it.cell.usage_rate - a.it.cell.usage_rate);
  return (
    <section className="qb-t qb-cmp" aria-labelledby="qb-cmp-h">
      <h2 id="qb-cmp-h">How often, against other teams</h2>
      <p>Share of rounds with that agent. The black line is other teams.</p>
      {by.length ? (
        <div className="qb-cols">
          {by.map(({ it, i }) => {
            const c = it.cell;
            return (
              <button key={it.key} type="button" className={`qb-col${i === sel ? " on" : ""}`} aria-pressed={i === sel}
                      data-tone={toneOf(it.w, who)} title={`${label(c.ability)}, ${c.zone}`}
                      aria-label={`${label(c.agent)} ${label(c.ability)}, ${c.zone}: ${pct(c.usage_rate)}, other teams ${pct(c.league_usage_rate)}`}
                      onClick={() => onSelect(i)}>
                <b>{pct(c.usage_rate)}</b>
                <span className="qb-tr">
                  <i style={{ height: `${clamp01(c.usage_rate) * 100}%` }} />
                  <u style={{ bottom: `${clamp01(c.league_usage_rate) * 100}%` }} />
                </span>
                <AgentFace face={faceOf(book, c.agent, c.ability)} />
              </button>
            );
          })}
        </div>
      ) : <p className="qb-empty">Nothing to compare for this filter.</p>}
    </section>
  );
}
