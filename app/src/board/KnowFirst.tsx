import { CONF_HELP, CONF_TEXT, type Who, label, pct } from "../data";
import { ConfMark } from "../ConfMark";
import { type AgentBook, faceOf } from "./agents";
import { AgentFace } from "./AgentFace";
import { type Item, toneOf } from "./model";

interface Props {
  items: Item[];
  sel: number;
  who: Who;
  book: AgentBook;
  onSelect: (i: number) => void;
}

/** The export's insight cards as a selectable list, each with its confidence and sample size. */
export function KnowFirst({ items, sel, who, book, onSelect }: Props) {
  const top = items.map((it, i) => ({ it, i })).filter(({ it }) => it.top);
  return (
    <div className="qb-know">
      <h2>Know these first</h2>
      {top.length === 0 && <p className="qb-sub">No habit here clears the bar for a headline. The markers show the strongest ones.</p>}
      {top.map(({ it, i }) => {
        const c = it.cell;
        return (
          <button key={it.key} type="button" className="qb-row" aria-pressed={i === sel} data-tone={toneOf(it.w, who)}
                  onClick={() => onSelect(i)}>
            <AgentFace face={faceOf(book, c.agent, c.ability)} />
            <span><strong>{label(c.ability)}</strong><small>{label(c.agent)}, {c.zone}</small></span>
            <em>{pct(c.usage_rate)}</em>
            {it.action && <p>{it.action}</p>}
            <span className="qb-conf" title={CONF_HELP}>
              <ConfMark conf={it.conf} /> {CONF_TEXT[it.conf]}
              <span className="qb-n"> · {c.rounds_with_cast} of {c.rounds_played} rounds</span>
            </span>
          </button>
        );
      })}
      <ul className="qb-key" aria-label="Colour key">
        <li><i className="qb-sw-them" />Helps {who === "them" ? "them" : "opponents"} win</li>
        <li><i className="qb-sw-you" />Helps you win</li>
        <li><i className="qb-sw-none" />No clear effect</li>
      </ul>
    </div>
  );
}
