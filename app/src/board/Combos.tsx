import { type Combo, type Who, label } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { COMBO_NOTE, comboCount, comboRead, comboWhen, delayText } from "./plays";

interface Props { combos: Combo[]; who: Who; book: AgentBook; className: string }

const comboKey = (c: Combo) => c.parts.map(([a, b, z]) => `${a}|${b}|${z}`).join(">");

/** Skills different agents use together, in order, with how often and what to expect. */
export function Combos({ combos, who, book, className }: Props) {
  return (
    <section className={`qb-t qb-combos ${className}`} aria-labelledby="qb-combos-h">
      <h2 id="qb-combos-h">Plays {who === "self" ? "you" : "they"} run together</h2>
      <ul className="qb-combolist">
        {combos.map((c) => (
          <li key={comboKey(c)}>
            <h3>{comboWhen(c)}</h3>
            <ol className="qb-parts" aria-label="In order">
              {c.parts.map(([agent, ability, zone, after], i) => (
                <li key={`${agent}|${ability}|${zone}`}>
                  <AgentFace face={faceOf(book, agent, ability)} />
                  <span className="qb-parttext">
                    <strong>{label(agent)} {label(ability)}</strong>
                    <span>{zone}</span>
                    <small>{delayText(after, i)}</small>
                  </span>
                </li>
              ))}
            </ol>
            <p className="qb-sub">{comboCount(c)}</p>
            <p className="qb-comboread">{comboRead(c, who)}</p>
          </li>
        ))}
      </ul>
      <p className="qb-fn">{COMBO_NOTE}</p>
    </section>
  );
}
