import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Form, WatchRound } from "../data";
import { Lineup } from "./Lineup";
import { BANDS, type Drill, type GameRounds, type UsedRound } from "./rounds";
import { RoundsTile } from "./RoundsTile";
import { TrapMap } from "./TrapMap";
import { WatchThese } from "./WatchThese";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const traps = [
  { area: "A", games: 5, rounds: 54, rounds_with_trap: 42, rate: 42 / 54, league_rate: 0.6 },
  { area: "B", games: 5, rounds: 54, rounds_with_trap: 12, rate: 12 / 54, league_rate: 0.3 },
];

const used = (round: number, band: UsedRound["band"], clock: string, won: boolean): UsedRound =>
  ({ round, band, clock, won, score: [1, 2], detail: `Round ${round} detail.` });
const game = (i: number, score: [number, number], u: UsedRound[], fielded = 12): GameRounds =>
  ({ key: `g${i}`, opponent: `Team ${i}`, played: `2025-08-0${i}`, score, fielded, used: u });
function drillOf(games: GameRounds[]): Drill {
  const all = games.flatMap((g) => g.used);
  return {
    used: all.length, fielded: games.reduce((n, g) => n + g.fielded, 0), won: all.filter((r) => r.won).length,
    bands: BANDS.map((b) => ({ ...b, n: all.filter((r) => r.band === b.id).length })), games,
  };
}

describe("RoundsTile (synthetic data)", () => {
  const d = drillOf([
    game(3, [13, 5], [used(4, "b1", "1:12", true), used(7, "setup", "Setup", false), used(15, "plant", "After plant", true)]),
    game(2, [9, 13], [], 8),
    game(1, [12, 12], [used(2, "b1", "1:05", false)], 10),
  ]);
  const html = renderToStaticMarkup(<RoundsTile d={d} title="Vyse Razorvine from C Bend" who="them" className="qb-s12" />);
  const t = text(html);
  it("shows the title and the counts", () => {
    expect(html).toContain('id="qb-rounds"');
    expect(html).toContain('tabindex="-1"');
    expect(t).toContain("Every round they did it");
    expect(t).toContain("Vyse Razorvine from C Bend");
    expect(t).toContain("4 of 30 rounds. Won 2 of those 4.");
  });
  it("shows only bands that were used, with counts", () => {
    expect((html.match(/aria-pressed="false"/g) ?? []).length).toBe(3);
    expect(t).toContain("Before barriers 1");
    expect(t).toContain("1:20 to 1:00 2");
    expect(t).toContain("After the plant 1");
    expect(t).not.toContain("1:40 to 1:20");
  });
  it("lists games with result, count and one chip per round, and words games with no use", () => {
    expect(t).toContain("vs Team 3, 3 Aug 2025, won 13-5");
    expect(t).toContain("vs Team 2, 2 Aug 2025, lost 9-13");
    expect(t).toContain("vs Team 1, 1 Aug 2025, drew 12-12");
    expect(t).toContain("3 of 12 rounds");
    expect(t).toContain("0 of 8 rounds Not used");
    expect((html.match(/class="qb-chip"/g) ?? []).length).toBe(4);
    expect(t).toContain("Round 4 1:12 Won");
    expect(t).toContain("Round 7 Setup Lost");
    expect(t).toContain("Round 15 After plant Won");
    expect(t).not.toContain("detail.");
    expect(t.indexOf("Team 3")).toBeLessThan(t.indexOf("Team 1"));
  });
  it("says you for self-scout and offers show all past 3 games", () => {
    const many = drillOf([1, 2, 3, 4, 5].map((i) => game(i, [13, 3], [used(i, "b0", "1:30", true)])));
    const s = text(renderToStaticMarkup(<RoundsTile d={many} title="x" who="self" className="qb-s12" />));
    expect(s).toContain("Every round you did it");
    expect(s).toContain("Show all 5 games");
    expect(s).not.toContain("Team 5");
    expect(t).not.toContain("Show all");
  });
});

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
