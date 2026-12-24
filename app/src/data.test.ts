import { afterEach, describe, expect, it, vi } from "vitest";
import { type MapMeta, label, loadTeam, pct, pp, toMap, zoneLabel } from "./data";

describe("zoneLabel (parity with models/40_zones.sql)", () => {
  it("joins super and region for normal super regions", () => {
    expect(zoneLabel({ super: "A", region: "Main", x: 0, y: 0 })).toBe("A Main");
    expect(zoneLabel({ super: "Mid", region: "Top", x: 0, y: 0 })).toBe("Mid Top");
  });
  it("shortens 'Attacker Side' and 'Defender Side'", () => {
    expect(zoneLabel({ super: "Attacker Side", region: "Spawn", x: 0, y: 0 })).toBe("Attacker Spawn");
    expect(zoneLabel({ super: "Defender Side", region: "Spawn", x: 0, y: 0 })).toBe("Defender Spawn");
  });
});

describe("toMap", () => {
  const meta: MapMeta = {
    slug: "test", name: "Test",
    xMultiplier: 2, yMultiplier: 3, xScalarToAdd: 10, yScalarToAdd: 20,
    callouts: [],
  };
  it("applies the valorant-api transform with the axes swap", () => {
    // u = y*xMultiplier + xScalarToAdd, v = x*yMultiplier + yScalarToAdd
    expect(toMap(meta, 1, 5)).toEqual([5 * 2 + 10, 1 * 3 + 20]);
    expect(toMap(meta, 0, 0)).toEqual([10, 20]);
    expect(toMap(meta, -4, 2)).toEqual([14, 8]);
  });
});

describe("label / pct / pp (parity with export/insights.py)", () => {
  it("label", () => {
    expect(label("dark-cover")).toBe("Dark Cover");
    expect(label("kayo")).toBe("KAY/O");
  });
  it("pct", () => {
    expect(pct(0.534)).toBe("53%");
  });
  it("pp", () => {
    expect(pp(0.014)).toBe("+1.4 pp");
    expect(pp(-0.0072)).toBe("\u22120.7 pp");
  });
});

describe("loadTeam", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes the columnar {cols, rows} format into cell objects", async () => {
    const cols = ["ability", "agent", "zone", "rounds_played", "usage_rate"];
    const raw = {
      team_id: "t1",
      team_name: "Team One",
      maps: {
        testmap: {
          rounds: 24,
          insights: [],
          sides: {
            attacker: { cols, rows: [["smoke", "omen", "A Main", 12, 0.5], ["flash", "kayo", "B Long", 12, 0.25]] },
            defender: { cols, rows: [] },
          },
        },
      },
    };
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => raw }));
    vi.stubGlobal("fetch", fetchMock);

    const team = await loadTeam("t1");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/teams\/t1\.json$/);
    expect(team.team_id).toBe("t1");
    expect(team.team_name).toBe("Team One");
    const m = team.maps.testmap;
    expect(m.rounds).toBe(24);
    expect(m.insights).toEqual([]);
    expect(m.sides.attacker).toEqual([
      { ability: "smoke", agent: "omen", zone: "A Main", rounds_played: 12, usage_rate: 0.5 },
      { ability: "flash", agent: "kayo", zone: "B Long", rounds_played: 12, usage_rate: 0.25 },
    ]);
    expect(Object.keys(m.sides.attacker[0])).toEqual(cols);
    expect(m.sides.defender).toEqual([]);
  });
});

import { secs } from "./data";
describe("timing and kay/o", () => {
  it("formats seconds and the kay/o slug", () => {
    expect(secs(1.6)).toBe("2 s");
    expect(secs(null)).toBe("–");
    expect(label("kay/o")).toBe("KAY/O");
  });
});

import { claimConfidence, worth, worthShort } from "./data";
describe("worth (parity with export/insights.py worth())", () => {
  it("calls small or uncertain effects 'none'", () => {
    expect(worth(0.008, 0.001).effect).toBe("none");          // under 1 pp
    expect(worth(0.03, 0.02).effect).toBe("none");            // CI crosses zero
    expect(worth(null, null).effect).toBe("unknown");
  });
  it("never prices a set-up, and its confidence is the habit's alone", () => {
    const w = worth(0.05, 0.001, 0.9);
    expect(w).toEqual({ effect: "setup", size: null, per_rounds: null });
    expect(worthShort(w, "them")).toBe("Set before the round");
    expect(claimConfidence("solid", w, null, 0)).toBe("solid");
  });
  it("sizes and converts to rounds", () => {
    expect(worth(0.02, 0.005)).toEqual({ effect: "helps", size: "slightly", per_rounds: 50 });
    expect(worth(-0.04, 0.01)).toEqual({ effect: "hurts", size: "clearly", per_rounds: 25 });
    expect(worth(0.08, 0.01)).toEqual({ effect: "helps", size: "strongly", per_rounds: 13 });
  });
  it("speaks from the viewer's side", () => {
    const helpsCaster = worth(0.03, 0.005);
    expect(worthShort(helpsCaster, "them")).toBe("Good for them");
    expect(worthShort(helpsCaster, "self")).toBe("Good for you");
    expect(worthShort(worth(-0.03, 0.005), "them")).toBe("Good for you");
    expect(worthShort(worth(0.0, 0.001), "them")).toBe("No real effect");
  });
  it("card confidence is the weaker of habit and worth claim", () => {
    expect(claimConfidence("solid", worth(0.03, 0.005), "solid", 400)).toBe("solid");
    expect(claimConfidence("solid", worth(0.03, 0.005), "maybe", 400)).toBe("maybe");
    expect(claimConfidence("solid", worth(0.0, 0.001), null, 120)).toBe("maybe");
    expect(claimConfidence("maybe", worth(0.0, 0.001), null, 400)).toBe("maybe");
  });
});
