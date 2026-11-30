import { describe, expect, it } from "vitest";
import { type CalBin, calibrationPoints, maxGap } from "./Calibration";

describe("calibrationPoints", () => {
  it("maps bin means into the plot frame", () => {
    const bins: CalBin[] = [
      { mean_pred: 0, mean_obs: 0, n: 3 },
      { mean_pred: 1, mean_obs: 1, n: 4 },
      { mean_pred: 0.5, mean_obs: 0.5, n: 5 },
    ];
    expect(calibrationPoints(bins)).toEqual([
      { cx: 20, cy: 200, n: 3 },
      { cx: 210, cy: 10, n: 4 },
      { cx: 115, cy: 105, n: 5 },
    ]);
  });

  it("skips null and empty bins", () => {
    const bins: CalBin[] = [
      { mean_pred: null, mean_obs: 0.4, n: 2 },
      { mean_pred: 0.4, mean_obs: null, n: 2 },
      { mean_pred: 0.3, mean_obs: 0.3, n: 0 },
      { mean_pred: 0.2, mean_obs: 0.8, n: 1 },
    ];
    const pts = calibrationPoints(bins);
    expect(pts).toHaveLength(1);
    expect(pts[0].n).toBe(1);
    expect(pts[0].cx).toBeCloseTo(58);
    expect(pts[0].cy).toBeCloseTo(48);
  });
});

describe("maxGap", () => {
  it("returns the largest absolute gap over non-empty bins", () => {
    const bins: CalBin[] = [
      { mean_pred: 0.1, mean_obs: 0.15, n: 10 },
      { mean_pred: 0.6, mean_obs: 0.4, n: 8 },
      { mean_pred: 0.9, mean_obs: 0.1, n: 0 },
      { mean_pred: null, mean_obs: null, n: 0 },
    ];
    expect(maxGap(bins)).toBeCloseTo(0.2);
  });

  it("is 0 with no usable bins", () => {
    expect(maxGap([])).toBe(0);
  });
});
