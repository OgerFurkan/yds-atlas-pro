import { type RefObject, useEffect } from "react";
import {
  COACH_HOVER_QUERY,
  COACH_LAUNCHER,
  coachLauncherLabel,
  expandedCoachWidth,
} from "../model/chat-launcher-layout";

export function useChatDocking(
  widget: RefObject<HTMLDivElement | null>,
  assessmentActive: boolean,
  open: boolean,
) {
  useEffect(() => {
    const bubble = widget.current?.querySelector<HTMLButtonElement>(".atlas-chat-launcher");
    if (assessmentActive || open || !bubble) return;
    const label = coachLauncherLabel(bubble);
    const hover = window.matchMedia(COACH_HOVER_QUERY);
    let frame = 0;
    function align() {
      if (!bubble) return;
      const rect = bubble.getBoundingClientRect();
      if (!rect.width) return;
      const shell = bubble.parentElement;
      if (!shell) return;
      // Use the viewport docking point even when a densely packed view needs an in-flow slot.
      const baseline = window.innerHeight - (parseFloat(getComputedStyle(shell).bottom) || 16);
      // Reserve the full capsule before hover so expansion cannot move the target away.
      const width =
        hover.matches || bubble.matches(":focus-visible")
          ? label
            ? expandedCoachWidth(label)
            : COACH_LAUNCHER.collapsed
          : COACH_LAUNCHER.collapsed;
      const left = rect.right - width;
      let bottom = baseline;
      {
        const actions = Array.from(
          document.querySelectorAll<HTMLElement>(
            "main button, main a[href], main input, main select, main textarea, main [role=button]",
          ),
        )
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.right > left - 4 && r.left < rect.right + 4)
          .sort((a, b) => b.bottom - a.bottom);
        for (const action of actions) {
          if (action.top < bottom + 4 && action.bottom > bottom - rect.height - 4)
            bottom = action.top - 5;
        }
      }
      const crowded = bottom < 72 + rect.height;
      shell.classList.toggle("atlas-chat-in-flow", crowded);
      bubble.style.translate = crowded ? "" : `0 ${Math.min(0, bottom - baseline)}px`;
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(align);
    }
    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    if (label) observer.observe(label);
    const mutations = new MutationObserver((entries) => {
      if (entries.some(({ target }) => !bubble.contains(target))) schedule();
    });
    mutations.observe(document.body, { subtree: true, childList: true });
    hover.addEventListener("change", schedule);
    bubble.addEventListener("focus", schedule);
    bubble.addEventListener("blur", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
      hover.removeEventListener("change", schedule);
      bubble.removeEventListener("focus", schedule);
      bubble.removeEventListener("blur", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      bubble.parentElement?.classList.remove("atlas-chat-in-flow");
      bubble.style.translate = "";
    };
  }, [assessmentActive, open, widget]);
}
