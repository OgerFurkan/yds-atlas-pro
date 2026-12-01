import { domAnimation, LazyMotion } from "motion/react";
import { create } from "motion/react-m";
import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePrefersReducedMotion } from "@/shared/hooks/use-prefers-reduced-motion";
import { ATLAS_MOTION } from "@/shared/lib/atlas-motion";
import { Button } from "@/shared/ui/button";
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
}: {
  onOpen: () => void;
  launcherRef: React.RefObject<HTMLButtonElement | null>;
  panelId: string;
}) {
  const { t } = useTranslation();
  const reduced = usePrefersReducedMotion();
  const [hover, setHover] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [expandedWidth, setExpandedWidth] = useState<number>(COACH_LAUNCHER.collapsed);
  const expanded = hover || keyboardFocus;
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
        animate={{ width: expanded ? expandedWidth : COACH_LAUNCHER.collapsed }}
        transition={{
          width: {
            duration: reduced ? 0 : ATLAS_MOTION.coachLayout / 1000,
            ease: [...ATLAS_MOTION.ease],
          },
        }}
        aria-expanded={false}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label={t("chat.launcher")}
        onPointerEnter={(event) =>
          setHover(event.pointerType === "mouse" && matchMedia(COACH_HOVER_QUERY).matches)
        }
        onPointerLeave={() => setHover(false)}
        onFocus={(event) => setKeyboardFocus(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setKeyboardFocus(false)}
        onClick={onOpen}
      >
        <CoachLauncherText animated={expanded && !reduced} />
        <CoachPortrait className="atlas-chat-portrait atlas-chat-portrait--launcher" />
      </MotionButton>
    </LazyMotion>
  );
}
