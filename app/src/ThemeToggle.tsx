import { type KeyboardEvent, type ReactNode, useRef } from "react";
import type { ThemePref } from "./theme";

const ICON = {
  width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
  stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const OPTIONS: { value: ThemePref; label: string; icon: ReactNode }[] = [
  {
    value: "system", label: "Match system",
    icon: (
      <svg {...ICON}>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
      </svg>
    ),
  },
  {
    value: "light", label: "Light",
    icon: (
      <svg {...ICON}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    ),
  },
  {
    value: "dark", label: "Dark",
    icon: (
      <svg {...ICON}>
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      </svg>
    ),
  },
];

export function ThemeToggle({ pref, onChange }: { pref: ThemePref; onChange: (p: ThemePref) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const cur = Math.max(0, OPTIONS.findIndex((o) => o.value === pref));
    const next = (cur + step + OPTIONS.length) % OPTIONS.length;
    onChange(OPTIONS[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div className="theme-toggle" role="radiogroup" aria-label="Appearance" onKeyDown={onKeyDown}>
      {OPTIONS.map((o, i) => {
        const on = o.value === pref;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            title={o.label}
            tabIndex={on ? 0 : -1}
            className={on ? "on" : undefined}
            onClick={() => onChange(o.value)}
          >
            {o.icon}
          </button>
        );
      })}
    </div>
  );
}
