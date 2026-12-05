// Adapted from Magic UI AnimatedCircularProgressBar (MIT). See docs/third-party/magic-ui.md.
import type { CSSProperties } from "react";
import "./animated-circular-progress-bar.css";

const circumference = 2 * Math.PI * 45;

import { NumberTicker } from "./number-ticker";

export function AnimatedCircularProgressBar({
  value,
  label,
  max = 100,
  valueText,
}: {
  value: number;
  label: string;
  max?: number;
  valueText?: string;
}) {
  return (
    <div
      className="atlas-result-gauge"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      style={{ "--atlas-gauge-circumference": circumference } as CSSProperties}
    >
      <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
        <circle className="atlas-result-gauge__track" cx="50" cy="50" r="45" />
        {value > 0 && (
          <circle
            className="atlas-result-gauge__fill"
            cx="50"
            cy="50"
            r="45"
            strokeDasharray={`${(value * circumference) / max} ${circumference}`}
          />
        )}
      </svg>
      <span aria-hidden="true" className="font-display font-semibold tabular-nums">
        <NumberTicker value={value} />
        {max === 100 ? (
          "%"
        ) : (
          <>
            /<NumberTicker value={max} changesOnly />
          </>
        )}
      </span>
    </div>
  );
}
