import type { CSSProperties } from "react";
import { CONF_HELP, CONF_TEXT, type Who, label, pct, worthLong, worthShort } from "../data";
import { ConfMark } from "../ConfMark";
import { type Item, stripColumns, toneOf } from "./model";
import { afterText, whenText } from "./rounds";

interface Props { item: Item | null; who: Who; onRounds?: () => void }

/** The selected habit: how often, the round strip, confidence and what to do about it. */
export function HabitDetail({ item, who, onRounds }: Props) {
  if (!item) {
    return (
      <section className="qb-t qb-side qb-detail" aria-live="polite">
        <h2>No clear habits here</h2>
        <p>Not enough rounds. Try the other side, another map or fewer filters.</p>
      </section>
    );
  }
  const c = item.cell;
  const when = whenText(c), after = afterText(c, who);
  return (
    <section className="qb-t qb-side qb-detail" data-tone={toneOf(item.w, who)} aria-live="polite"
             aria-label="Selected habit">
      <div className="qb-bigrow">
        <div className="qb-big">{pct(c.usage_rate)}</div>
        <div className="qb-tag" title={worthLong(item.w)}>{worthShort(item.w, who)}</div>
      </div>
      <h2>{label(c.agent)} uses {label(c.ability)} from {c.zone}</h2>
      <div className="qb-strip" style={{ "--n": stripColumns(c.rounds_played) } as CSSProperties}
           role="img" aria-label={`${c.rounds_with_cast} of ${c.rounds_played} rounds`}>
        {Array.from({ length: c.rounds_played }, (_, k) => <i key={k} className={k < c.rounds_with_cast ? "on" : undefined} />)}
      </div>
      <p>{c.rounds_with_cast} of {c.rounds_played} rounds with {label(c.agent)}. Other teams: {pct(c.league_usage_rate)}.</p>
      {when && <p>{when}</p>}
      {after && <p>{after}</p>}
      {onRounds && <button type="button" className="qb-seerounds" onClick={onRounds}>See the rounds</button>}
      <p className="qb-conf" title={CONF_HELP}>
        <ConfMark conf={item.conf} /> {CONF_TEXT[item.conf]}, from {c.rounds_played} rounds
      </p>
      <p className="qb-do">{item.action ?? worthLong(item.w)}</p>
    </section>
  );
}
