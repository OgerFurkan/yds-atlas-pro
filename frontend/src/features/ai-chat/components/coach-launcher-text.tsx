// Adapted from Magic UI Morphing Text and Sparkles Text (MIT).
// See docs/third-party/magic-ui.md.
import { animate } from "motion/react";
import { useEffect, useId, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

const phrases = ["coachName", "coachWord", "coachPractice", "coachLearn"] as const;
const firstChangeMs = 700;
const wordCadenceMs = 1600;
const morphSeconds = 0.44;
const sparkleTones = ["gold", "champagne", "lavender"];

function paintWord(layer: HTMLSpanElement, weight: number) {
  // Magic UI builds a merged silhouette from inverse blur and nonlinear opacity.
  const blur = Math.min(4.5, 2 / Math.max(weight, 0.01) - 2);
  layer.style.filter = `blur(${blur}px)`;
  layer.style.opacity = String(weight ** 0.4);
}

export function CoachLauncherText({ animated }: { animated: boolean }) {
  const { t } = useTranslation();
  const words = useMemo(() => phrases.map((phrase) => t(`chat.${phrase}`)), [t]);
  const filterId = useId();
  const labelRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef<HTMLSpanElement>(null);
  const nextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const label = labelRef.current;
    const text = textRef.current;
    const current = currentRef.current;
    const next = nextRef.current;
    if (!label || !text || !current || !next) return;

    const settle = (word: string) => {
      current.textContent = word;
      current.style.removeProperty("filter");
      current.style.removeProperty("opacity");
      next.textContent = "";
      next.style.removeProperty("filter");
      next.style.removeProperty("opacity");
      text.style.removeProperty("filter");
      label.style.removeProperty("--coach-sparkle-dip");
      delete label.dataset.morphing;
    };

    settle(words[0]);
    if (!animated) return;

    let cursor = 0;
    let playing: ReturnType<typeof animate> | undefined;
    let timeout: number;
    const threshold = `url(#${filterId})`;
    const changeWord = () => {
      cursor = (cursor + 1) % words.length;
      const upcoming = words[cursor];
      next.textContent = upcoming;
      label.dataset.morphing = "true";
      text.style.filter = threshold;
      const paint = (progress: number) => {
        paintWord(current, 1 - progress);
        paintWord(next, progress);
        // The Sparkles Text scale/opacity pulse shares the morph's progress.
        label.style.setProperty("--coach-sparkle-dip", String(Math.sin(Math.PI * progress)));
      };
      paint(0);
      playing = animate(0, 1, {
        duration: morphSeconds,
        ease: "linear",
        onUpdate: paint,
        onComplete: () => settle(upcoming),
      });
      timeout = window.setTimeout(changeWord, wordCadenceMs);
    };
    timeout = window.setTimeout(changeWord, firstChangeMs);

    return () => {
      window.clearTimeout(timeout);
      playing?.stop();
      settle(words[0]);
    };
  }, [animated, filterId, words]);

  return (
    <span aria-hidden="true" className="atlas-chat-launcher__label" ref={labelRef}>
      {words.map((word) => (
        <span key={word} className="atlas-chat-launcher__measure">
          {word}
        </span>
      ))}
      <span className="atlas-chat-launcher__words" ref={textRef}>
        <span ref={currentRef} />
        <span ref={nextRef} />
      </span>
      {animated && (
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            <filter id={filterId} colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 16 -6.5"
              />
            </filter>
          </defs>
        </svg>
      )}
      {sparkleTones.map((tone) => (
        <svg
          key={tone}
          data-tone={tone}
          className="atlas-chat-launcher__sparkle"
          viewBox="0 0 12 12"
          focusable="false"
          aria-hidden="true"
        >
          <path d="M6 .5C6.7 4 8 5.3 11.5 6 8 6.7 6.7 8 6 11.5 5.3 8 4 6.7.5 6 4 5.3 5.3 4 6 .5Z" />
        </svg>
      ))}
    </span>
  );
}
