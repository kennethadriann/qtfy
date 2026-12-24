import { type CSSProperties, useState } from "react";
import type { Face } from "./agents";

interface Props {
  face: Face;
  /** Show the ability icon badge. */
  badge?: boolean;
  className?: string;
}

/** Agent portrait on its card gradient, with the ability icon as a badge. Falls back to initials. */
export function AgentFace({ face, badge = true, className = "qb-face" }: Props) {
  const [broken, setBroken] = useState<string | null>(null);
  const [badBadge, setBadBadge] = useState<string | null>(null);
  const showPortrait = face.portrait !== null && broken !== face.portrait;
  const showBadge = badge && face.ability !== null && badBadge !== face.ability;
  return (
    <span className={className} style={{ "--g": face.gradient } as CSSProperties} aria-hidden="true">
      {showPortrait
        ? <img src={face.portrait!} alt="" loading="lazy" onError={() => setBroken(face.portrait)} />
        : <span className="qb-initials">{face.initials}</span>}
      {showBadge && <img className="qb-ab" src={face.ability!} alt="" loading="lazy" onError={() => setBadBadge(face.ability)} />}
    </span>
  );
}
