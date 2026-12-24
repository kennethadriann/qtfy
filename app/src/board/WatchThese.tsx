import type { WatchRound } from "../data";
import { type WatchPlan, aliveText, roundClock, roundTitle } from "./plan";

function Group({ title, icon, rounds }: { title: string; icon: string; rounds: WatchRound[] }) {
  return (
    <div className="qb-wgroup">
      <h3><span aria-hidden="true">{icon} </span>{title}</h3>
      {rounds.length ? (
        <ul>
          {rounds.map((r) => (
            <li key={`${r.played}|${r.opponent}|${r.round}`}>
              <strong>{roundTitle(r)}</strong>
              <small>{roundClock(r)}</small>
              <small>{aliveText(r)}</small>
            </li>
          ))}
        </ul>
      ) : <p className="qb-sub">No rounds like this yet.</p>}
    </div>
  );
}

/** Past rounds with their strongest current habit, where it held and where it was beaten. */
export function WatchThese({ plan, className }: { plan: WatchPlan; className: string }) {
  return (
    <section className={`qb-t qb-watch ${className}`} aria-labelledby="qb-watch-h">
      <h2 id="qb-watch-h">Rounds to watch</h2>
      <p className="qb-habit">{plan.habit}</p>
      <div className="qb-wcols">
        <Group title="It worked" icon="✓" rounds={plan.worked} />
        <Group title="It got beaten" icon="✗" rounds={plan.beaten} />
      </div>
    </section>
  );
}
