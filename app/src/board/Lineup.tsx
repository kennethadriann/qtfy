import { type Form, type Who, label } from "../data";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { STALE_NOTE, agentShare, droppedText, lineupText, seasonText } from "./plan";

interface Props { form: Form; who: Who; book: AgentBook; className: string }

/** Agents over the last few games on this map, how settled the line-up is, and agents not seen lately. */
export function Lineup({ form, who, book, className }: Props) {
  const dropped = droppedText(form.dropped, who);
  return (
    <section className={`qb-t qb-lineup ${className}`} aria-labelledby="qb-lineup-h">
      <h2 id="qb-lineup-h">Who {who === "them" ? "they" : "you"} play now</h2>
      <p>{lineupText(form)}. {seasonText(form)}.</p>
      {form.stale && <p className="qb-warn">{STALE_NOTE}</p>}
      <ul className="qb-faces" aria-label={who === "them" ? "Their agents" : "Your agents"}>
        {form.lineup.map(({ agent, games }) => (
          <li key={agent}>
            <AgentFace face={faceOf(book, agent)} badge={false} />
            <span>{label(agent)}{agentShare(games, form) && <small>{agentShare(games, form)}</small>}</span>
          </li>
        ))}
      </ul>
      {dropped && (
        <>
          <ul className="qb-faces qb-dropped" aria-label="Not seen lately">
            {form.dropped.map((a) => (
              <li key={a}><AgentFace face={faceOf(book, a)} badge={false} /><span>{label(a)}</span></li>
            ))}
          </ul>
          <p className="qb-sub">{dropped}</p>
        </>
      )}
    </section>
  );
}
