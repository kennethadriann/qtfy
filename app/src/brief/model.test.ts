import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Brief, BriefCall, Scorecard } from "../data";
import { BriefBody, ScorecardTile } from "./Brief";
import {
  LICENCE_LINE, binPoints, briefsLine, briefsState, dateLabel, expectLine, groupCalls, happenedLine, inTen, labelShares,
  matchLabel, outcomeText, pickBrief, sampleLine, scoreLabel, sealBrief, sortBriefs, tally, tallyLine, trackMarks,
} from "./model";

function call(p: Partial<BriefCall> = {}): BriefCall {
  return {
    side: "attacker", agent: "sova", ability: "recon-bolt", zone: "A Main", text: "They recon A Main early.",
    forecast: 0.8, league: 0.3, prior_rounds: 37, prior_with: 31, confidence: "solid",
    actual: 0.75, rounds: 12, rounds_with: 9, outcome: "right", ...p,
  };
}
function brief(p: Partial<Brief> = {}): Brief {
  return {
    id: 1, us: "Cloud9", opponent: "G2 Esports", team_id: "g2", event: "Masters", played: "2025-08-18", map: "haven",
    score: [13, 8], prior_games: 14,
    calls: [
      call(),
      call({ side: "defender", agent: "killjoy", ability: "turret", text: "Turret on B.", outcome: "wrong", actual: 0.1, rounds_with: 1 }),
      call({ agent: "breach", ability: "fault-line", text: "Breach stuns mid.", outcome: "not_tested", actual: null, rounds: 0, rounds_with: 0 }),
      call({ side: "defender", text: "Second defend call.", outcome: "right" }),
    ],
    ...p,
  };
}

describe("sealing", () => {
  it("removes the score and every call result before Reveal", () => {
    const s = sealBrief(brief());
    expect("score" in s).toBe(false);
    for (const c of s.calls) {
      for (const k of ["actual", "rounds", "rounds_with", "outcome"]) expect(k in c).toBe(false);
    }
    expect(s.calls[0]).toMatchObject({ text: "They recon A Main early.", forecast: 0.8, prior_with: 31 });
  });

  it("renders no result, score or tally in the DOM before Reveal", () => {
    const b = brief();
    const html = renderToStaticMarkup(createElement(BriefBody, {
      sealed: sealBrief(b), results: null, flipped: 0, book: new Map(), onReveal: () => {}, onSeal: () => {},
    }));
    expect(html).toContain("What we&#x27;d have told you before this match");
    expect(html).toContain("Written from 14 earlier games on this map. Nothing from this match.");
    expect(html).toContain("Expect about 8 in 10 rounds. Other teams: 3 in 10.");
    expect(html).toContain("31 of 37 earlier rounds");
    expect(html).toContain("Reveal");
    expect(html).toContain("Right means the match landed closer to our number than to what other teams do.");
    for (const hidden of ["Happened in", "qbr-out", "\"qbr-res\"", "qbr-mk-real", "Wrong", "Not tested", "13–8", "13", "data-outcome", "right,"]) {
      expect(html).not.toContain(hidden);
    }
  });

  it("after Reveal shows flipped calls only, then the score and tally once all have flipped", () => {
    const b = brief();
    const props = { sealed: sealBrief(b), results: b, book: new Map(), onReveal: () => {}, onSeal: () => {} };
    const half = renderToStaticMarkup(createElement(BriefBody, { ...props, flipped: 1 }));
    expect(half).toContain("Happened in 9 of 12 rounds");
    expect(half).not.toContain("Wrong");
    expect(half).not.toContain("13–8");
    const all = renderToStaticMarkup(createElement(BriefBody, { ...props, flipped: 4 }));
    expect(all).toContain("Cloud9 13–8 G2 Esports");
    expect(all).toContain("2 right, 1 wrong, 1 not tested");
    expect(all).toContain("Not tested: they didn&#x27;t play Breach");
    expect(all).toContain("Seal it again");
  });
});

describe("briefs state", () => {
  it("null briefs means local-only, not an error", () => {
    expect(briefsState(null)).toBe("local_only");
    expect(briefsState(undefined)).toBe("loading");
    expect(briefsState([])).toBe("empty");
    expect(briefsState([brief()])).toBe("ready");
    expect(LICENCE_LINE).toBe("Single-match results stay on the analyst's machine because of the data licence.");
  });
});

describe("match picking", () => {
  const old = brief({ id: 1, played: "2025-03-01" });
  const best = brief({ id: 2, played: "2025-06-01", calls: [call(), call()] });
  const newest = brief({ id: 3, played: "2025-08-18", calls: [call({ outcome: "wrong" })] });
  it("sorts newest first and defaults to the newest, never the best", () => {
    expect(sortBriefs([old, newest, best]).map((b) => b.id)).toEqual([3, 2, 1]);
    expect(pickBrief([old, best, newest], null)?.id).toBe(3);
    expect(pickBrief([old, best, newest], 99)?.id).toBe(3);
    expect(pickBrief([old, best, newest], 1)?.id).toBe(1);
    expect(pickBrief([], null)).toBeNull();
  });
  it("labels the match", () => {
    expect(matchLabel(newest)).toBe("Cloud9 vs G2 Esports, Haven, 18 Aug 2025");
    expect(dateLabel("2025-01-05T19:00:00Z")).toBe("5 Jan 2025");
    expect(dateLabel("soon")).toBe("soon");
    expect(scoreLabel(newest)).toBe("Cloud9 13–8 G2 Esports");
  });
});

describe("grouping", () => {
  it("groups by side, attack first, keeping brief order and index", () => {
    const g = groupCalls(brief().calls);
    expect(g.map((x) => x.heading)).toEqual(["When they attack", "When they defend"]);
    expect(g[0].calls.map((c) => c.index)).toEqual([0, 2]);
    expect(g[1].calls.map((c) => c.index)).toEqual([1, 3]);
  });
  it("drops empty sides", () => {
    expect(groupCalls([call({ side: "defender" })]).map((x) => x.side)).toEqual(["defender"]);
    expect(groupCalls([])).toEqual([]);
  });
});

describe("wording", () => {
  it("speaks in 'about X in 10'", () => {
    expect(inTen(0.84)).toBe(8);
    expect(inTen(0.05)).toBe(1);
    expect(inTen(1.4)).toBe(10);
    expect(inTen(-0.1)).toBe(0);
    expect(expectLine({ forecast: 0.84, league: 0.27 })).toBe("Expect about 8 in 10 rounds. Other teams: 3 in 10.");
    expect(sampleLine({ prior_with: 31, prior_rounds: 37 })).toBe("31 of 37 earlier rounds");
  });
  it("names the agent when a call was not tested", () => {
    expect(outcomeText({ rounds: 0, outcome: "not_tested", agent: "breach" })).toBe("Not tested: they didn't play Breach");
    expect(outcomeText({ rounds: 0, outcome: "not_tested", agent: "kayo" })).toBe("Not tested: they didn't play KAY/O");
    expect(outcomeText({ rounds: 3, outcome: "not_tested", agent: "breach" })).toBe("Not tested: only 3 rounds with Breach");
    expect(outcomeText({ rounds: 0, outcome: "right", agent: "sova" })).toBe("Right");
    expect(outcomeText({ rounds: 0, outcome: "wrong", agent: "sova" })).toBe("Wrong");
  });
  it("says what happened only for tested calls", () => {
    expect(happenedLine(call())).toBe("Happened in 9 of 12 rounds");
    expect(happenedLine(call({ outcome: "not_tested" }))).toBeNull();
  });
});

describe("tally", () => {
  it("counts each outcome", () => {
    const t = tally(brief().calls);
    expect(t).toEqual({ right: 2, wrong: 1, not_tested: 1 });
    expect(tallyLine(t)).toBe("2 right, 1 wrong, 1 not tested");
    expect(tallyLine(tally([]))).toBe("0 right, 0 wrong, 0 not tested");
  });
});

describe("track", () => {
  it("places other teams, our call and what happened on 0..100", () => {
    expect(trackMarks(call({ league: 0.3, forecast: 0.8, actual: 0.75 }))).toEqual({ league: 30, forecast: 80, actual: 75 });
  });
  it("clamps and hides the result mark when not tested", () => {
    expect(trackMarks(call({ league: -0.2, forecast: 1.3, actual: null, outcome: "not_tested" })))
      .toEqual({ league: 0, forecast: 100, actual: null });
    expect(trackMarks(call({ actual: 0.5, outcome: "not_tested" })).actual).toBeNull();
  });
});

describe("scorecard", () => {
  const sc: Scorecard = {
    briefs: 1993,
    labels: { solid: { tested: 200, right: 150, not_tested: 20 }, maybe: { tested: 0, right: 0, not_tested: 4 }, too_few: { tested: 50, right: 20, not_tested: 1 } },
    bins: [{ bin: 0, n: 0, said: 0.1, happened: 0.2 }, { bin: 1, n: 40, said: 0.3, happened: 0.35 }, { bin: 2, n: 160, said: 0.7, happened: 1.2 }],
  };
  it("gives right share of tested calls per label, solid then maybe", () => {
    expect(labelShares(sc)).toEqual([
      { conf: "solid", name: "Sure", tested: 200, right: 150, share: 0.75 },
      { conf: "maybe", name: "Fairly sure", tested: 0, right: 0, share: null },
    ]);
    expect(labelShares({ ...sc, labels: {} })).toEqual([]);
    expect(briefsLine(sc)).toBe("Across 1,993 past briefs");
  });
  it("plots bins with samples, clamped to the unit square", () => {
    const p = binPoints(sc.bins);
    expect(p.map((x) => x.bin)).toEqual([1, 2]);
    expect(p[1].y).toBe(1);
    expect(p[1].r).toBeGreaterThan(p[0].r);
  });
  it("renders the scorecard tile", () => {
    const html = renderToStaticMarkup(createElement(ScorecardTile, { scorecard: sc }));
    expect(html).toContain("Across 1,993 past briefs");
    expect(html).toContain("75%");
  });
});
