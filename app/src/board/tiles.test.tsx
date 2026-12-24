import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Form, WatchRound } from "../data";
import { Lineup } from "./Lineup";
import { TrapMap } from "./TrapMap";
import { WatchThese } from "./WatchThese";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const traps = [
  { area: "A", games: 5, rounds: 54, rounds_with_trap: 42, rate: 42 / 54, league_rate: 0.6 },
  { area: "B", games: 5, rounds: 54, rounds_with_trap: 12, rate: 12 / 54, league_rate: 0.3 },
];

describe("match-plan tiles (synthetic data)", () => {
  it("TrapMap shows counts, the lightest site, our plants and the footnote", () => {
    const t = text(renderToStaticMarkup(
      <TrapMap traps={traps} plants={[{ area: "A", plants: 9 }]} team="Fnatic" who="them" className="qb-s4" />));
    expect(t).toContain("Where their traps go");
    expect(t).toContain("42 of 54 defense rounds, last 5 games");
    expect(t).toContain("We planted here 9 times");
    expect(t).toContain("Lightest");
    expect(t).toContain("Every team leaves B lighter on this map.");
    expect(t).toContain("A lean, not proof.");
  });
  it("TrapMap hides plants when none are given", () => {
    expect(renderToStaticMarkup(<TrapMap traps={traps} plants={null} team="Cloud9" who="self" className="qb-s4" />))
      .not.toContain("planted");
  });
  it("Lineup shows partial agents, season, dropped agents and the old-data note", () => {
    const form: Form = {
      lineup: [{ agent: "omen", games: 3 }, { agent: "jett", games: 2 }], recent_games: 3, settled: false,
      season: 2025, stale: true, dropped: ["astra"],
    };
    const t = text(renderToStaticMarkup(<Lineup form={form} who="self" book={new Map()} className="qb-s4" />));
    expect(t).toContain("Changed within the last 3 games");
    expect(t).toContain("2 of 3");
    expect(t).not.toContain("3 of 3");
    expect(t).toContain("Old data: check recent VODs");
    expect(t).toContain("You have not played these lately: Astra");
  });
  it("WatchThese groups rounds by outcome", () => {
    const r: WatchRound = {
      opponent: "Example Team", played: "2025-03-03", round: 9, score: [4, 4], clock: "0:30", into_map: "20:15",
      before: 0.5, after: 0.6, alive: [1, 1, 1, 0], swing: 0.1, won: false,
    };
    const t = text(renderToStaticMarkup(<WatchThese plan={{ habit: "Killjoy Alarmbot from A Site", worked: [], beaten: [r] }} className="qb-s12" />));
    expect(t).toContain("It worked");
    expect(t).toContain("It got beaten");
    expect(t).toContain("vs Example Team, 3 Mar 2025, round 9 at 4-4");
    expect(t).toContain("Players alive went from 1v1 to 1v0");
  });
});
