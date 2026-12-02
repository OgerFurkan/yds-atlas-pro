import type { CSSProperties } from "react";

const confettiTargets = [
  [8, 16, -165],
  [20, 9, 120],
  [31, 24, -205],
  [43, 8, -110],
  [53, 20, 155],
  [65, 10, -170],
  [78, 24, 130],
  [91, 18, 180],
  [9, 48, -200],
  [24, 40, 110],
  [37, 52, -130],
  [54, 40, 155],
  [66, 56, -180],
  [94, 44, 145],
  [16, 69, 125],
  [39, 75, -160],
  [58, 68, 190],
  [82, 68, -120],
] as const;

export function AnswerConfetti() {
  return (
    <span className="atlas-discovery-card__confetti" aria-hidden="true">
      {Array.from({ length: 32 }, (_, index) => {
        const burst = Math.floor(index / 8);
        const [x, y, spin] = confettiTargets[(index * 5 + burst * 3) % confettiTargets.length];
        return (
          <i
            key={`${burst}/${x}`}
            style={
              {
                "--x": `${x}%`,
                "--y": `${y}%`,
                "--spin": `${spin}deg`,
                "--delay": `${burst * 420 + (index % 3) * 30}ms`,
              } as CSSProperties
            }
          />
        );
      })}
    </span>
  );
}
