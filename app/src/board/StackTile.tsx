import { type Stacks, type Who, pct } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { STACK_NOTE, noTells, stackCount, stackRows, tellReads, tellText, tellTitle } from "./plays";

interface Props { stacks: Stacks; who: Who; book: AgentBook; className: string }

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/** How often each site holds 3 or more defenders against the league, and the skills that give a stack away. */
export function StackTile({ stacks, who, book, className }: Props) {
  const rows = stackRows(stacks);
  return (
    <section className={`qb-t qb-stacks ${className}`} aria-labelledby="qb-stacks-h">
      <h2 id="qb-stacks-h">How {who === "self" ? "you" : "they"} stack sites</h2>
      <p>Defense rounds with 3 or more defenders on a site. The black line is other teams.</p>
      <div className="qb-stackbody">
        <ul className="qb-traprows">
          {rows.map((r) => (
            <li key={r.area} data-area={r.area}>
              <span className="qb-site" aria-hidden="true">{r.area}</span>
              <div className="qb-trapmid">
                <div className="qb-trapbar" role="img"
                     aria-label={`${r.area} site: stacked in ${pct(r.rate)} of defense rounds, other teams ${pct(r.league_rate)}`}>
                  <i style={{ width: `${clamp01(r.rate) * 100}%` }} />
                  <u style={{ left: `${clamp01(r.league_rate) * 100}%` }} />
                </div>
                <small>{stackCount(r, stacks)}</small>
              </div>
              <div className="qb-trapnum">
                <b>{pct(r.rate)}</b>
                {r.most && <span className="qb-light">Most</span>}
              </div>
            </li>
          ))}
        </ul>
        <div className="qb-tellbox">
          <h3>Skills that give it away</h3>
          {tellReads(stacks.tells, who).map((x) => <p key={x} className="qb-tellread">{x}</p>)}
          {stacks.tells.length ? (
            <ul className="qb-tells">
              {stacks.tells.map((t) => (
                <li key={`${t.agent}|${t.ability}|${t.zone}|${t.area}`}>
                  <AgentFace face={faceOf(book, t.agent, t.ability)} />
                  <div>
                    <strong>{tellTitle(t)}</strong>
                    <p>{tellText(t, who)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="qb-sub">{noTells(who)}</p>}
        </div>
      </div>
      <p className="qb-fn">{STACK_NOTE}</p>
    </section>
  );
}
