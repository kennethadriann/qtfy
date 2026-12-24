import { type Who, label } from "../data";
import type { AgentBook } from "../board/agents";
import { Combos } from "../board/Combos";
import { watchFor } from "../board/plan";
import { drill } from "../board/rounds";
import { RoundsTile } from "../board/RoundsTile";
import { WatchThese } from "../board/WatchThese";
import { EXAMPLE_HABIT as H, EXAMPLE_LINE, EXAMPLE_ROUNDS, EXAMPLE_TAG, EXAMPLE_WATCH } from "./example";
import "./example.css";

/** Says that what follows is made up. Every example view starts with this. */
export function ExampleNote({ title }: { title: string }) {
  return (
    <div className="qb-t qbx-note" role="note">
      <span className="qbx-tag">{EXAMPLE_TAG}</span>
      <div><h2>{title}</h2><p>{EXAMPLE_LINE}</p></div>
    </div>
  );
}

/** The match-level tiles, filled with made-up data when the real files are not on this machine. */
export function ExampleTiles({ book, who }: { book: AgentBook; who: Who }) {
  const d = drill(EXAMPLE_ROUNDS, H.map, H.side, H, who);
  const plan = watchFor(EXAMPLE_WATCH, "example", H.map, H.side);
  return (
    <section className="qbx" aria-label="Example of the match-level views">
      <ExampleNote title="With your own match data, you also get this" />
      <Combos combos={EXAMPLE_ROUNDS[H.map][H.side].combos ?? []} who={who} book={book} className="" />
      {d && <RoundsTile d={d} title={`${label(H.agent)} ${label(H.ability)} from ${H.zone}`} who={who} className="" />}
      {plan && <WatchThese plan={plan} className="" />}
    </section>
  );
}
