// Made-up match data, so the views that need private match files still work in the public demo.
// Nothing here comes from a real match. The app shows it only when those files are missing, always under EXAMPLE_LINE.
import type { Brief, BriefCall, Combo, Conf, HabitRounds, HabitRoundsSide, Side, Watch } from "../data";

export const EXAMPLE_TAG = "Example";
export const EXAMPLE_LINE = "Made-up teams and numbers. Real match results stay on the coach's own computer because of the data license.";
export const EXAMPLE_TEAM = "Example team";
const MAP = "lotus";
const PLAYED = "example match";

/** The app's own forecast rule: earlier rounds plus 30 rounds at other teams' rate. */
const forecast = (k: number, n: number, league: number) => (k + 30 * league) / (n + 30);

function call(side: Side, agent: string, ability: string, zone: string, text: string, confidence: Conf,
  league: number, [k, n]: [number, number], [hit, of]: [number, number]): BriefCall {
  const f = forecast(k, n, league), actual = of ? hit / of : null;
  return {
    side, agent, ability, zone, text, confidence, league, forecast: f, prior_rounds: n, prior_with: k,
    actual, rounds: of, rounds_with: hit,
    outcome: actual === null ? "not_tested" : Math.abs(actual - f) < Math.abs(actual - league) ? "right" : "wrong",
  };
}

export const EXAMPLE_BRIEFS: Brief[] = [{
  id: 0, us: "Your team", opponent: EXAMPLE_TEAM, team_id: "example", event: "Example", played: PLAYED, map: MAP,
  score: [13, 10], prior_games: 8,
  calls: [
    call("attacker", "omen", "dark-cover", "A Tree", "Omen Dark Cover from A Tree", "solid", 0.2, [52, 90], [7, 12]),
    call("attacker", "fade", "haunt", "A Lobby", "Fade Haunt from A Lobby", "maybe", 0.12, [27, 90], [4, 12]),
    call("attacker", "raze", "paint-shells", "C Main", "Raze Paint Shells from C Main", "maybe", 0.1, [24, 84], [1, 12]),
    call("defender", "viper", "poison-cloud", "C Main", "Viper Poison Cloud from C Main, set before barriers drop", "solid", 0.4, [68, 86], [9, 11]),
    call("defender", "vyse", "razorvine", "C Bend", "Vyse Razorvine from C Bend, set before barriers drop", "maybe", 0.15, [31, 80], [5, 11]),
    call("defender", "cypher", "trapwire", "A Main", "Cypher Trapwire from A Main, set before barriers drop", "maybe", 0.3, [30, 60], [0, 0]),
  ],
}];

export const EXAMPLE_HABIT = { agent: "omen", ability: "dark-cover", zone: "A Tree", side: "attacker" as Side, map: MAP };

const COMBOS: Combo[] = [
  { parts: [["omen", "dark-cover", "A Tree", 0], ["fade", "haunt", "A Lobby", 2]], rounds: 14, of: 36, games: 3, league: 0.08, first: 1 },
  { parts: [["raze", "paint-shells", "C Main", 0], ["omen", "paranoia", "C Lobby", 1], ["fade", "seize", "C Main", 3]], rounds: 8, of: 36, games: 3, league: 0.03, first: 42 },
];
const none: HabitRoundsSide = { agents: {}, habits: {} };
const twelve = Array.from({ length: 12 }, (_, i) => i + 1);
/** Rounds 1 to 12 with a running score; `w` marks the rounds won. */
function firstHalf(w: string): [number, number, number, boolean, number][] {
  let us = 0, them = 0;
  return twelve.map((round) => {
    const won = w[round - 1] === "w";
    const row: [number, number, number, boolean, number] = [round, us, them, won, 30 + (round - 1) * 105];
    if (won) us += 1; else them += 1;
    return row;
  });
}
export const EXAMPLE_ROUNDS: HabitRounds = {
  [MAP]: {
    games: [
      { opponent: "Opponent A", played: PLAYED, score: [13, 9] },
      { opponent: "Opponent B", played: PLAYED, score: [10, 13] },
      { opponent: "Opponent C", played: PLAYED, score: [13, 11] },
    ],
    rounds: { 0: firstHalf("wwlwwlwlwwlw"), 1: firstHalf("lwlllwwlwllw"), 2: firstHalf("wlwwlwlwwlwl") },
    attacker: {
      agents: { omen: { 0: twelve, 1: twelve, 2: twelve } },
      combos: COMBOS,
      habits: {
        "dark-cover|A Tree": [
          [0, 1, 2, false, 1, 9, true, 31], [0, 2, 3, false, 1, 14, true, 28], [0, 4, 1, false, 1, 11, true, 35],
          [0, 5, 24, false, -1, 30, false, 52], [0, 8, 2, false, -1, 7, true, null], [0, 10, 1, false, 1, 12, true, 40],
          [1, 2, 2, false, 1, 10, true, 33], [1, 4, 47, false, -1, 55, true, null], [1, 7, 3, false, 1, 19, true, 44],
          [1, 11, 1, false, -1, 8, true, null],
          [2, 1, 1, false, 1, 13, true, 36], [2, 3, 2, false, 1, 9, true, 29], [2, 6, 26, false, 1, 34, false, 58],
          [2, 7, 4, false, -1, 12, true, 61], [2, 9, 2, false, 1, 16, true, 38],
        ],
      },
    },
    defender: none,
  },
};

export const EXAMPLE_WATCH: Watch = {
  example: { [MAP]: { attacker: {
    habit: "Omen Dark Cover from A Tree",
    rounds: [
      { opponent: "Opponent A", played: PLAYED, round: 10, score: [6, 3], clock: "0:41", into_map: "16:56", before: 0.44, after: 0.81, alive: [4, 4, 4, 2], swing: 0.37, won: true },
      { opponent: "Opponent B", played: PLAYED, round: 11, score: [4, 6], clock: "0:19", into_map: "18:19", before: 0.51, after: 0.24, alive: [5, 5, 3, 5], swing: 0.27, won: false },
    ],
  } } },
};

/** Examples only stand in for real files. `null` means "looked, and it is not on this machine"; any real file turns them off. */
export const showExamples = (watch: unknown, rounds: { teamId: string; data: unknown } | undefined, teamId: string | null): boolean =>
  watch === null && rounds?.teamId === teamId && rounds?.data === null;
