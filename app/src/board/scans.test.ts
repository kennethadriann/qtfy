import { describe, expect, it } from "vitest";
import type { Scan } from "../data";
import { scanAim, scanArrow, scanCount, scanTitle } from "./scans";

const s: Scan = { agent: "sova", ability: "recon-bolt", zone: "A Main", toward: "A Site", deg: 0, k: 18, n: 20, others: 0.6,
  rounds_with_cast: 20, rounds_played: 50, median_cast_s: 8, setup_share: 0 };
const pos = new Map<string, [number, number]>([["A Main", [0.5, 0.5]]]);
const meta = { xMultiplier: 0.00007, yMultiplier: -0.00007 };

describe("scans", () => {
  it("turns the aim into a minimap arrow, with the axes swapped", () => {
    const up = scanArrow(s, meta, pos, 0.1)!;
    expect([up.x2, up.y2].map((n) => +n.toFixed(3))).toEqual([0.5, 0.4]);
    const right = scanArrow({ ...s, deg: 90 }, meta, pos, 0.1)!;
    expect([right.x2, right.y2].map((n) => +n.toFixed(3))).toEqual([0.6, 0.5]);
    expect(scanArrow({ ...s, zone: "Nowhere" }, meta, pos)).toBeNull();
  });
  it("words the habit with its sample and other teams", () => {
    expect(scanTitle(s)).toBe("Sova Recon Bolt from A Main, aiming towards A Site");
    expect(scanTitle({ ...s, toward: null })).toBe("Sova Recon Bolt from A Main");
    expect(scanCount(s)).toBe("20 of 50 rounds with Sova.");
    expect(scanAim(s)).toBe("Same direction in 18 of 20 (90%). Other teams: 60%.");
  });
});
