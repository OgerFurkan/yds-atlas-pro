import { domAnimation, LazyMotion } from "motion/react";
import { create } from "motion/react-m";
import { useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefersReducedMotion } from "@/shared/hooks/use-prefers-reduced-motion";
import { ATLAS_MOTION } from "@/shared/lib/atlas-motion";
import { Button } from "@/shared/ui/button";
import type { useChatCorner } from "../hooks/use-chat-corner";
import {
  COACH_HOVER_QUERY,
  COACH_LAUNCHER,
  coachLauncherLabel,
  expandedCoachWidth,
} from "../model/chat-launcher-layout";
import { CoachLauncherText } from "./coach-launcher-text";
import { CoachPortrait } from "./coach-portrait";

const MotionButton = create(Button);

export function ChatLauncher({
  onOpen,
  launcherRef,
  panelId,
  placement,
}: {
  onOpen: () => void;
  launcherRef: React.RefObject<HTMLButtonElement | null>;
  panelId: string;
  placement: ReturnType<typeof useChatCorner>;
}) {
  const { t } = useTranslation();
  const reduced = usePrefersReducedMotion();
  const [hover, setHover] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [expandedWidth, setExpandedWidth] = useState<number>(COACH_LAUNCHER.collapsed);
  const [mobile, setMobile] = useState(() => matchMedia("(width < 48rem)").matches);
  const expanded = !mobile && (hover || keyboardFocus);
  useEffect(() => {
    const query = matchMedia("(width < 48rem)");
    const change = () => setMobile(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useLayoutEffect(() => {
    const launcher = launcherRef.current;
    const label = launcher && coachLauncherLabel(launcher);
    if (!label) return;
    const measure = () => setExpandedWidth(expandedCoachWidth(label));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    return () => observer.disconnect();
  }, [launcherRef]);
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionButton
        ref={launcherRef}
        variant="secondary"
        className="atlas-chat-launcher"
        data-expanded={expanded}
        initial={false}
        animate={{ width: mobile ? 48 : expanded ? expandedWidth : COACH_LAUNCHER.collapsed }}
        transition={{
          width: {
            duration: reduced ? 0 : ATLAS_MOTION.coachLayout / 1000,
            ease: [...ATLAS_MOTION.ease],
          },
        }}
        aria-expanded={false}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-describedby={`${panelId}-placement`}
        aria-keyshortcuts="Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight"
        aria-label={t("chat.launcher")}
        onPointerEnter={(event) =>
          setHover(event.pointerType === "mouse" && matchMedia(COACH_HOVER_QUERY).matches)
        }
        onPointerLeave={() => setHover(false)}
        onFocus={(event) => setKeyboardFocus(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setKeyboardFocus(false)}
        {...placement.launcherEvents}
        onClick={(event) => {
          if (!placement.consumeDragClick(event)) onOpen();
        }}
      >
        <span id={`${panelId}-placement`} className="sr-only">
          {t("chat.launcherPlacement")}
        </span>
        <CoachLauncherText animated={expanded && !reduced} />
        <CoachPortrait className="atlas-chat-portrait atlas-chat-portrait--launcher" />
      </MotionButton>
    </LazyMotion>
  );
}
