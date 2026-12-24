import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Combo, Form, MapMeta, Scan, Stacks, WatchRound } from "../data";
import { Combos } from "./Combos";
import { Lineup } from "./Lineup";
import { COMBO_NOTE, STACK_NOTE, tellRead } from "./plays";
import { BANDS, type Drill, type GameRounds, type UsedRound } from "./rounds";
import { RoundsTile } from "./RoundsTile";
import { SCAN_NOTE, scanAim, scanCount, scanTitle, scanWhen } from "./scans";
import { ScanTile } from "./ScanTile";
import { StackTile } from "./StackTile";
import { TrapMap } from "./TrapMap";
import { WatchThese } from "./WatchThese";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const traps = [
  { area: "A", games: 5, rounds: 54, rounds_with_trap: 42, rate: 42 / 54, league_rate: 0.6 },
  { area: "B", games: 5, rounds: 54, rounds_with_trap: 12, rate: 12 / 54, league_rate: 0.3 },
];

const used = (round: number, band: UsedRound["band"], clock: string, won: boolean): UsedRound =>
  ({ round, band, clock, won, next: { ours: won, first: true, after: 4 }, planted: won, score: [1, 2], detail: `Round ${round} detail.` });
const game = (i: number, score: [number, number], u: UsedRound[], fielded = 12): GameRounds =>
  ({ key: `g${i}`, opponent: `Team ${i}`, played: `2025-08-0${i}`, score, fielded, used: u });
function drillOf(games: GameRounds[]): Drill {
  const all = games.flatMap((g) => g.used);
  return {
    used: all.length, fielded: games.reduce((n, g) => n + g.fielded, 0), won: all.filter((r) => r.won).length,
    openings: all.length, opened: all.filter((r) => r.next?.ours).length, plants: all.filter((r) => r.planted).length,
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
    expect(t).toContain("4 of 30 rounds.");
    expect(t).toContain("Got first blood 50% 2 of 4");
    expect(t).toContain("not proof that the skill caused it");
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
    expect(t).toContain("Round 4 1:12 Got first blood Won");
    expect(t).toContain("Round 7 Setup Lost first blood Lost");
    expect(t).toContain("Round 15 After plant Got first blood Won");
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

describe("ScanTile (synthetic data)", () => {
  const meta: MapMeta = { slug: "testmap", name: "Testmap", xMultiplier: 1, yMultiplier: 1, xScalarToAdd: 0, yScalarToAdd: 0, callouts: [] };
  const pos = new Map<string, [number, number]>([["A Main", [0.3, 0.4]], ["Mid", [0.5, 0.5]]]);
  const scan = (p: Partial<Scan>): Scan => ({
    agent: "sova", ability: "recon-bolt", zone: "A Main", toward: "A Site", deg: 0, k: 7, n: 10, others: 0.4,
    rounds_with_cast: 12, rounds_played: 20, median_cast_s: null, setup_share: 0.6, ...p,
  });
  const scans = [
    scan({}),
    scan({ agent: "fade", ability: "haunt", deg: 90, toward: null, setup_share: 0, median_cast_s: null }),
    scan({ agent: "kayo", ability: "zeropoint", zone: "Mid", deg: 180, toward: "B Link", setup_share: 0, median_cast_s: 20 }),
    scan({ agent: "skye", ability: "seekers", zone: "Nowhere", deg: 45 }),
  ];
  const html = renderToStaticMarkup(<ScanTile scans={scans} meta={meta} pos={pos} who="them" book={new Map()} className="qb-s12" />);
  const t = text(html);
  const svg = html.slice(html.indexOf("<svg"), html.indexOf("</svg>"));

  it("shows the title, lead, footnote and reuses the map base", () => {
    expect(html).toContain('class="qb-t qb-scans qb-s12"');
    expect(t).toContain("Their usual scans");
    expect(t).toContain("Where they stand and the way they usually aim.");
    expect(html).toContain('class="qb-map qb-scanmap"');
    expect(html).toContain('class="qb-metal"');
    expect(html).toContain("--m:url(");
    expect(html).not.toContain("qb-grp");
    expect(html).toContain('<p class="qb-fn">');
    expect(t).toContain(SCAN_NOTE);
  });
  it("draws one arrow with a head per scan on the map, named in the label", () => {
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="3 scans shown on the Testmap minimap"');
    expect((svg.match(/class="qb-arw"/g) ?? []).length).toBe(3);
    expect((svg.match(/<polygon/g) ?? []).length).toBe(3);
    expect((svg.match(/class="qb-arw-out"/g) ?? []).length).toBe(3);
    expect(svg).toContain('x1="30" y1="40"');
  });
  it("numbers the badges like the list and spreads badges that share a zone", () => {
    const nums = [...svg.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((m) => m[1]);
    expect(nums).toEqual(["1", "2", "3"]);
    const cs = [...svg.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    const [a, b] = cs;
    expect(a[1]).toBe(b[1]);
    expect(Math.abs(a[0] - b[0])).toBeGreaterThanOrEqual(a[2] * 2);
    expect(cs[2]).toEqual([50, 50, a[2]]);
    expect((html.match(/class="qb-scannum"/g) ?? []).length).toBe(4);
    expect(t).toMatch(/ 1 .*Sova Recon Bolt.* 2 .*Fade Haunt.* 3 .*KAY\/O Zeropoint.* 4 .*Skye Seekers/);
  });
  it("lists each scan with face, title, count, aim and timing only when known", () => {
    expect(html.match(/<ol class="qb-scanlist">/g)).toHaveLength(1);
    expect((html.match(/class="qb-face"/g) ?? []).length).toBe(4);
    for (const s of scans) {
      expect(t).toContain(scanTitle(s));
      expect(t).toContain(scanCount(s));
      expect(t).toContain(scanAim(s));
    }
    expect(scanWhen(scans[1])).toBeNull();
    const fade = html.slice(html.indexOf(scanTitle(scans[1])), html.indexOf(scanTitle(scans[2])));
    expect((fade.match(/<p>/g) ?? []).length).toBe(2);
    expect(t).toContain(scanWhen(scans[0])!);
    expect(t).toContain(scanWhen(scans[2])!);
  });
  it("says your for self-scout and words a single scan", () => {
    const s = renderToStaticMarkup(<ScanTile scans={scans.slice(2, 3)} meta={meta} pos={pos} who="self" book={new Map()} className="qb-s12" />);
    expect(text(s)).toContain("Your usual scans");
    expect(text(s)).toContain("Where you stand and the way you usually aim.");
    expect(s).toContain('aria-label="1 scan shown on the Testmap minimap"');
  });
  it("keeps the wording plain", () => {
    expect(t).not.toMatch(/[\u00b7\u2014]/);
    expect(t).not.toMatch(/\b[A-Z]{4,}\b/);
  });
});

describe("team play tiles (synthetic data)", () => {
  const stacks: Stacks = {
    rounds: 100, games: 9,
    sites: [{ area: "C", stacked: 20, rate: 0.2, league_rate: 0.25, avg: 2 }, { area: "A", stacked: 41, rate: 0.41, league_rate: 0.43, avg: 2.31 }],
    tells: [{ agent: "raze", ability: "paint-shells", zone: "A Main", area: "A", stacked: 16, rounds: 19, usual: 0.38, forecast: 0.7 }],
  };
  const combos: Combo[] = [
    { parts: [["omen", "dark-cover", "A Lobby", 0], ["breach", "flashpoint", "A Main", 2.2]], rounds: 25, of: 76, games: 6, league: 0.1, first: 0.3 },
    { parts: [["sova", "recon-bolt", "Mid", 0], ["jett", "cloudburst", "Mid", 0.2], ["kayo", "flash-drive", "B Main", 1]], rounds: 9, of: 40, games: 4, league: 0.05, first: 40 },
  ];

  it("StackTile shows one trap-style row per site, the most stacked site, the tells and the note", () => {
    const html = renderToStaticMarkup(<StackTile stacks={stacks} who="them" book={new Map()} className="qb-s4" />);
    const t = text(html);
    expect(html).toContain('class="qb-t qb-stacks qb-s4"');
    expect(t).toContain("How they stack sites");
    expect(t).toContain("Defense rounds with 3 or more defenders on a site. The black line is other teams.");
    expect((html.match(/class="qb-trapbar"/g) ?? []).length).toBe(2);
    expect(t.indexOf("41 of 100 rounds. 2.3 defenders on average")).toBeLessThan(t.indexOf("20 of 100 rounds. 2.0 defenders on average"));
    expect((t.match(/\bMost\b/g) ?? []).length).toBe(1);
    expect(t).toMatch(/41% Most/);
    expect(html).toContain("left:43%");
    expect(t).toContain("Skills that give it away");
    expect(t).toContain("Raze Paint Shells from A Main");
    expect(t).toContain("They had 3 or more on A in 16 of 19 rounds (84%). Usually 38%.");
    expect(t).toContain(tellRead(stacks.tells[0], "them"));
    expect(t).toContain(STACK_NOTE);
  });
  it("StackTile says you for self-scout and words a map with no tells", () => {
    const t = text(renderToStaticMarkup(<StackTile stacks={{ ...stacks, tells: [] }} who="self" book={new Map()} className="qb-s12" />));
    expect(t).toContain("How you stack sites");
    expect(t).toContain("No skill clearly gives your stacks away on this map.");
    expect(t).not.toContain("Raze");
  });
  it("Combos shows one card per combo with timing, parts in order, counts and what to watch for", () => {
    const html = renderToStaticMarkup(<Combos combos={combos} who="them" book={new Map()} className="qb-s8" />);
    const t = text(html);
    expect(html).toContain('class="qb-t qb-combos qb-s8"');
    expect(t).toContain("Plays they run together");
    expect((html.match(/<h3>/g) ?? []).length).toBe(2);
    expect(t).toContain("As barriers drop");
    expect(t).toContain("Usually around 1:00 on the round timer");
    expect(t).toContain("Omen Dark Cover A Lobby First");
    expect(t).toContain("Breach Flashpoint A Main 2 seconds later");
    expect(t).toContain("Jett Cloudburst Mid Same moment");
    expect(t).toContain("KAY/O Flash Drive B Main 1 second after the first");
    expect(t.indexOf("Sova")).toBeLessThan(t.indexOf("KAY/O"));
    expect(t).toContain("25 of 76 rounds with these agents (33%). Other teams: 10%.");
    expect(t).toContain("When you see Omen Dark Cover from A Lobby, watch for Breach Flashpoint.");
    expect(t).toContain(COMBO_NOTE);
  });
  it("Combos says you for self-scout", () => {
    const t = text(renderToStaticMarkup(<Combos combos={combos.slice(0, 1)} who="self" book={new Map()} className="qb-s12" />));
    expect(t).toContain("Plays you run together");
    expect(t).toContain("Change the order or the spot.");
  });
});
