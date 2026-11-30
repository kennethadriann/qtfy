export interface CalBin { mean_pred: number | null; mean_obs: number | null; n: number }

function usable(b: CalBin): b is CalBin & { mean_pred: number; mean_obs: number } {
  return b.n > 0 && b.mean_pred !== null && b.mean_obs !== null;
}

export function calibrationPoints(bins: CalBin[], size = 190, pad = 20): { cx: number; cy: number; n: number }[] {
  return bins.filter(usable).map((b) => ({
    cx: pad + size * b.mean_pred,
    cy: pad - 10 + size * (1 - b.mean_obs),
    n: b.n,
  }));
}

export function maxGap(bins: CalBin[]): number {
  return bins.filter(usable).reduce((m, b) => Math.max(m, Math.abs(b.mean_pred - b.mean_obs)), 0);
}

export function CalibrationChart({ bins }: { bins: CalBin[] }) {
  const pts = calibrationPoints(bins);
  const gap = Math.round(maxGap(bins) * 100);
  return (
    <svg
      viewBox="0 0 220 220"
      role="img"
      aria-label={`Calibration: predicted versus actual round win rate in ${pts.length} bins; largest gap ${gap} points`}
    >
      <rect x={20} y={10} width={190} height={190} fill="none" className="cal-frame" />
      <line x1={20} y1={200} x2={210} y2={10} strokeDasharray="4 4" className="cal-diag" />
      {pts.map((p, i) => (
        <circle key={i} cx={p.cx} cy={p.cy} r={5} className="cal-dot" />
      ))}
      <text x={115} y={216} textAnchor="middle" className="cal-axis">PREDICTED</text>
      <text x={12} y={105} textAnchor="middle" transform="rotate(-90 12 105)" className="cal-axis">ACTUAL</text>
    </svg>
  );
}
