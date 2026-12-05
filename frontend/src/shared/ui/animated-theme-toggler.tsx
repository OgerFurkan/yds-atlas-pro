// Adapted from Magic UI AnimatedThemeToggler (MIT). See docs/third-party/magic-ui.md.
import { Moon, Sun } from "lucide-react";
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { ATLAS_MOTION } from "@/shared/lib/atlas-motion";
import { Button } from "./button";

type Theme = "light" | "dark";

export function AnimatedThemeToggler({
  label,
  getTheme,
  onThemeChange,
}: {
  label: string;
  getTheme: () => Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const stopCurrent = useRef<((applyPending: boolean) => void) | null>(null);
  useEffect(() => () => stopCurrent.current?.(false), []);

  function toggle() {
    stopCurrent.current?.(true);
    const next = getTheme() === "dark" ? "light" : "dark";
    const root = document.documentElement;
    if (
      !button.current ||
      !document.startViewTransition ||
      document.hidden ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      onThemeChange(next);
      return;
    }

    const rect = button.current.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const maxRadius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const radius = (100 * maxRadius * Math.SQRT2) / Math.hypot(width, height);
    const origin = `${(100 * x) / width}% ${(100 * y) / height}%`;

    let transition: ViewTransition | undefined;
    let applied = false;
    let closed = false;
    function apply() {
      if (applied || closed) return;
      applied = true;
      flushSync(() => onThemeChange(next));
    }
    function finish(applyPending: boolean) {
      if (closed) return;
      if (applyPending) apply();
      closed = true;
      transition?.skipTransition();
      if (stopCurrent.current === finish) {
        stopCurrent.current = null;
        delete root.dataset.atlasThemeTransition;
        root.style.removeProperty("--atlas-theme-reveal-origin");
        root.style.removeProperty("--atlas-theme-reveal-radius");
        root.style.removeProperty("--atlas-theme-transition-duration");
      }
    }

    root.dataset.atlasThemeTransition = "active";
    root.style.setProperty("--atlas-theme-reveal-origin", origin);
    root.style.setProperty("--atlas-theme-reveal-radius", `${radius}%`);
    root.style.setProperty("--atlas-theme-transition-duration", `${ATLAS_MOTION.theme}ms`);
    stopCurrent.current = finish;
    try {
      transition = document.startViewTransition(apply);
      // The snapshot starts its CSS reveal as soon as the browser constructs it.
      // Consume all three promises, including the skipped-transition path.
      void transition.ready.catch(() => finish(true));
      void transition.updateCallbackDone.catch(() => finish(false));
      void transition.finished.then(
        () => finish(true),
        () => finish(true),
      );
    } catch {
      finish(true);
    }
  }

  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      title={label}
      className="atlas-header__control atlas-header__control--theme size-9 rounded-full"
      onClick={toggle}
    >
      <Sun className="dark:hidden" size={17} aria-hidden="true" />
      <Moon className="hidden dark:block" size={17} aria-hidden="true" />
    </Button>
  );
}
