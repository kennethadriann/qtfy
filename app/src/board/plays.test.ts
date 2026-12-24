import { describe, expect, it } from "vitest";
import type { Combo, Stacks } from "../data";
import { comboCount, comboRead, comboWhen, delayText, partText, stackCount, stackRows, tellRead, tellReads, tellText, tellTitle } from "./plays";

const combo: Combo = {
  parts: [["omen", "dark-cover", "A Lobby", 0], ["breach", "flashpoint", "A Lobby", 0.2]],
  rounds: 25, of: 76, games: 6, league: 0.1, first: 0.3,
};
const stacks: Stacks = {
  rounds: 100, games: 9,
  sites: [{ area: "C", stacked: 20, rate: 0.2, league_rate: 0.2, avg: 2 }, { area: "A", stacked: 41, rate: 0.41, league_rate: 0.43, avg: 2.31 }],
  tells: [{ agent: "raze", ability: "paint-shells", zone: "A Main", area: "A", stacked: 16, rounds: 19, usual: 0.38, forecast: 0.7 }],
};

describe("combos", () => {
  it("words when a combo starts and how its parts follow", () => {
    expect(comboWhen(combo)).toBe("As barriers drop");
    expect(comboWhen({ first: 40 })).toBe("Usually around 1:00 on the round timer");
    expect([delayText(0, 0), delayText(0.2, 1), delayText(1.2, 1), delayText(3, 2)]).toEqual(["First", "Same moment", "1 second later", "3 seconds after the first"]);
  });
  it("gives counts, the league rate and what to expect", () => {
    expect(partText(combo.parts[1])).toBe("Breach Flashpoint from A Lobby");
    expect(comboCount(combo)).toBe("25 of 76 rounds with these agents (33%). Other teams: 10%.");
    expect(comboRead(combo, "them")).toBe("When you see Omen Dark Cover from A Lobby, watch for Breach Flashpoint.");
    expect(comboRead(combo, "self")).toContain("Change the order");
  });
});

describe("stacks", () => {
  it("sorts sites and marks the most stacked one", () => {
    expect(stackRows(stacks).map((r) => [r.area, r.most])).toEqual([["A", true], ["C", false]]);
    expect(stackRows({ ...stacks, sites: stacks.sites.map((s) => ({ ...s, stacked: 0 })) }).some((r) => r.most)).toBe(false);
    expect(stackCount(stackRows(stacks)[0], stacks)).toBe("41 of 100 rounds. 2.3 defenders on average");
  });
  it("words a tell with its sample and the usual rate", () => {
    const [t] = stacks.tells;
    expect(tellTitle(t)).toBe("Raze Paint Shells from A Main");
    expect(tellText(t, "them")).toBe("They had 3 or more on A in 16 of 19 rounds (84%). Usually 38%.");
    expect(tellRead({ ...t, forecast: 0.5 }, "them")).toContain("is likely stacked");
    expect(tellRead({ ...t, forecast: 0.49 }, "them")).toContain("more often than usual");
    expect(tellRead(t, "them")).toContain("After 30 seconds it tells you little");
    expect(tellReads([t, { ...t, ability: "boom-bot" }, { ...t, area: "C" }], "them")).toHaveLength(2);
    expect(tellRead(t, "self")).toContain("your A stack");
  });
});
