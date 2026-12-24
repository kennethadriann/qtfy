import { describe, expect, it } from "vitest";
import type { HabitRounds } from "../data";
import { afterText, bandOf, clockText, drill, nextText, whenText } from "./rounds";

const cell = { ability: "dark-cover", zone: "A Tree", agent: "omen" };
const data: HabitRounds = {
  lotus: {
    games: [{ opponent: "New", played: "2025-08-03", score: [13, 5] }, { opponent: "Other", played: "2025-07-01", score: [4, 13] },
      { opponent: "Old", played: "2025-02-01", score: [13, 9] }],
    rounds: { 0: [[1, 0, 0, true, 45], [2, 1, 0, false, 150], [3, null, null, true, 260]], 1: [[1, 0, 0, true, 45]], 2: [[1, 0, 0, false, 40]] },
    defender: {
      agents: { omen: { 0: [1, 2, 3], 2: [1] } },
      habits: { "dark-cover|A Tree": [[0, 1, -8.2, false, 1, 12.4, true, 50], [0, 2, 28.4, false, -1, 29.4, false, null], [0, 3, 95, true, 0, null, true, 80]] },
    },
    attacker: { agents: {}, habits: {} },
  },
};

describe("rounds behind a habit (synthetic data)", () => {
  it("reads the round timer", () => {
    expect(clockText(0, false)).toBe("1:40");
    expect(clockText(28.4, false)).toBe("1:11");
    expect(clockText(-3, false)).toBe("Setup");
    expect(clockText(70, true)).toBe("After plant");
    expect(clockText(120, false)).toBe("0:00");
  });
  it("puts casts in 20-second bands", () => {
    expect([bandOf(-1, false), bandOf(0, false), bandOf(19.9, false), bandOf(20, false), bandOf(99, false), bandOf(130, false), bandOf(5, true)])
      .toEqual(["setup", "b0", "b0", "b1", "b4", "b4", "plant"]);
  });
  it("lists games newest first, skips games without the agent, keeps games with no use", () => {
    const d = drill(data, "lotus", "defender", cell)!;
    expect(d.games.map((g) => [g.opponent, g.used.length, g.fielded])).toEqual([["New", 3, 3], ["Old", 0, 1]]);
    expect([d.used, d.fielded, d.won]).toEqual([3, 4, 2]);
    expect([d.openings, d.opened, d.plants]).toEqual([1, 1, 1]);
    expect(d.games[0].used.map((r) => nextText(r.next))).toEqual(["Got first blood", "Lost the next kill", "No kill after"]);
    expect(d.bands.reduce((n, b) => n + b.n, 0)).toBe(3);
  });
  it("writes a sentence that finds the round in a VOD", () => {
    const [a, b, c] = drill(data, "lotus", "defender", cell)!.games[0].used.map((r) => r.detail);
    expect(a).toBe("Round 1 at 0-0, set up before barriers drop. They got first blood 12 seconds after barriers drop. Spike planted 0:50 after barriers drop. Round won. About 0:45 into the map, when barriers drop.");
    expect(b).toBe("Round 2 at 1-0, at 1:11 on the round timer, 0:28 after barriers drop. The opponent got the next kill 1 second later. No plant. Round lost. About 2:58 into the map.");
    expect(c).toBe("Round 3, 1:35 after barriers drop, after the plant. Nobody died after it. Round won. About 5:55 into the map.");
  });
  it("returns null without local data or without the habit", () => {
    expect(drill(null, "lotus", "defender", cell)).toBeNull();
    expect(drill(data, "bind", "defender", cell)).toBeNull();
    expect(drill(data, "lotus", "attacker", cell)).toBeNull();
  });
  it("words the typical time from aggregates", () => {
    expect(whenText({ setup_share: 0.8, median_cast_s: 3 })).toBe("Usually set up before barriers drop.");
    expect(whenText({ setup_share: 0, median_cast_s: 28.4 })).toBe("Usually first used around 1:11 on the round timer.");
    expect(whenText({ setup_share: 0, median_cast_s: null })).toBeNull();
  });
  it("words what usually follows, and stays quiet on small samples", () => {
    expect(afterText({ opening_rounds: 58, opening_won: 35 }, "them")).toBe("After it, they got first blood in 35 of 58 rounds (60%).");
    expect(afterText({ opening_rounds: 58, opening_won: 35 }, "self")).toContain("you got");
    expect(afterText({ opening_rounds: 7, opening_won: 7 }, "them")).toBeNull();
    expect(afterText({}, "them")).toBeNull();
  });
});
