import type { Conf } from "./data";

const LEVEL: Record<Conf, number> = { solid: 3, maybe: 2, too_few: 1 };

/** Confidence as signal bars: filled bars carry the meaning, so it reads without colour. The words sit next to it. */
export function ConfMark({ conf }: { conf: Conf }) {
  return (
    <svg className="conf-mark" viewBox="0 0 14 12" width="14" height="12" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <rect key={i} x={i * 5} y={8 - i * 4} width="4" height={4 + i * 4} rx="1" fill="currentColor"
              opacity={i < LEVEL[conf] ? 1 : 0.22} />
      ))}
    </svg>
  );
}
