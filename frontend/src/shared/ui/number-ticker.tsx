/*
MIT License

Copyright (c) Magic UI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { animate, useInView, useMotionValue } from "motion/react";
import { type ComponentPropsWithoutRef, useLayoutEffect, useMemo, useRef } from "react";
import { ATLAS_MOTION } from "@/shared/lib/atlas-motion";
import { cn } from "@/shared/lib/utils";

interface NumberTickerProps extends ComponentPropsWithoutRef<"span"> {
  value: number;
  startValue?: number;
  direction?: "up" | "down";
  delay?: number;
  decimalPlaces?: number;
  locale?: string;
  changesOnly?: boolean;
  decorative?: boolean;
}

export function NumberTicker({
  value,
  startValue = 0,
  direction = "up",
  delay = 0,
  className,
  decimalPlaces = 0,
  locale,
  changesOnly = false,
  decorative = false,
  ...props
}: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const visual = useRef<HTMLSpanElement>(null);
  const from = changesOnly || direction === "down" ? value : startValue;
  const target = !changesOnly && direction === "down" ? startValue : value;
  const motionValue = useMotionValue(from);
  const inView = useInView(ref);
  const format = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimalPlaces,
        maximumFractionDigits: decimalPlaces,
      }),
    [locale, decimalPlaces],
  );

  useLayoutEffect(() => {
    const node = visual.current;
    if (!node) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const draw = (latest: number) => {
      node.dataset.tickerCurrent = format.format(latest);
    };
    const unsubscribe = motionValue.on("change", draw);
    const canAnimate = inView && !document.hidden && !preference.matches;
    const animation =
      canAnimate && motionValue.get() !== target
        ? animate(motionValue, target, {
            duration: ATLAS_MOTION.ticker / 1000,
            ease: "easeOut",
            delay,
          })
        : undefined;
    function settle() {
      animation?.stop();
      motionValue.jump(target);
      draw(target);
    }
    function checkActivity() {
      if (document.hidden || preference.matches) settle();
    }
    if (canAnimate || (!changesOnly && !preference.matches && !document.hidden))
      draw(motionValue.get());
    else settle();
    document.addEventListener("visibilitychange", checkActivity);
    preference.addEventListener("change", checkActivity);
    return () => {
      animation?.stop();
      unsubscribe();
      document.removeEventListener("visibilitychange", checkActivity);
      preference.removeEventListener("change", checkActivity);
    };
  }, [changesOnly, delay, inView, format, motionValue, target]);

  return (
    <span ref={ref} className={cn("atlas-ticker", className)} {...props}>
      {!decorative && <span className="sr-only">{format.format(target)}</span>}
      <span
        ref={visual}
        aria-hidden="true"
        className="atlas-ticker__visual"
        data-ticker-current={format.format(from)}
        data-ticker-target={format.format(target)}
      />
    </span>
  );
}
