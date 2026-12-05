import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { useOnlineAssessment } from "@/features/learning-game/hooks/use-online-assessment";
import {
  hasActiveLocalGame,
  preserveUnreadableSession,
  readSession,
} from "@/features/learning-game/task-storage";
import { withLocalWordWrite } from "@/features/word-library/library-storage";
import type {
  DailyGroup,
  DailyGroupPreset,
  OpenStudyTask,
} from "@/features/word-library/model/daily-groups";
import type { Notify } from "@/shared/lib/notify";

export function useStudyNavigation(
  online: ReturnType<typeof useOnlineAssessment>,
  navigate: (screen: "game") => void,
  notify: Notify,
  refreshProgress: () => Promise<void>,
) {
  const { t } = useTranslation();
  const [taskEntry, setTaskEntry] = useState<"cancel" | "resume" | null>(null);
  const [gamePreset, setGamePreset] = useState<DailyGroupPreset | null>(null);
  const clearGamePreset = useCallback(() => setGamePreset(null), []);
  const completedAssessment = online.view?.status === "complete" ? online.view.id : null;
  const lastRefreshedAssessment = useRef<string | null>(null);
  useEffect(() => {
    if (!completedAssessment || lastRefreshedAssessment.current === completedAssessment) return;
    lastRefreshedAssessment.current = completedAssessment;
    void refreshProgress().catch(() =>
      notify.error("Sonuç kaydedildi. Hesap verilerini yeniden yükle."),
    );
  }, [completedAssessment, notify, refreshProgress]);

  function openAssessment(discard: boolean, resume = false) {
    setTaskEntry(discard ? "cancel" : resume ? "resume" : null);
    setGamePreset(null);
    if (online.view?.status === "active") online.setPractice(false);
    else if (online.view && (discard || resume)) online.forget();
    navigate("game");
  }

  function beginDayStudy(group: DailyGroup, dayStudy: boolean) {
    if (readSession() && hasActiveLocalGame()) {
      notify.info(t("taskIntro.chooseSavedTask"));
    }
    setTaskEntry(null);
    if (online.view && online.view.status !== "active") online.forget();
    setGamePreset({
      day: group.day,
      wordIds: group.playableWords.map((word) => word.id),
      dayStudy,
    });
    if (dayStudy) online.setPractice(false);
    navigate("game");
  }

  function studyDailyGroup(group: DailyGroup, dayStudy = false) {
    if (readSession() || !hasActiveLocalGame()) return beginDayStudy(group, dayStudy);
    void withLocalWordWrite(preserveUnreadableSession)
      .then((preserved) => {
        if (preserved) notify.info(t("library.daily.studyPicker.draftArchived"));
        beginDayStudy(group, dayStudy);
      })
      .catch(() => notify.error(t("taskIntro.discardFailed")));
  }

  const saved = readSession();
  let openStudy: OpenStudyTask | undefined;
  if (online.view?.status === "active") {
    openStudy = {
      day: online.view.day,
      kind: "online",
      resume: () => openAssessment(false),
      cancel: () => openAssessment(true),
    };
  } else if (saved && !saved.saved && !saved.tutorial) {
    const results = saved.phase === "complete";
    openStudy = {
      day: saved.day,
      kind: results ? "results" : saved.localPractice ? "practice" : "local",
      resume: () => openAssessment(false, true),
      cancel: results ? undefined : () => openAssessment(true),
    };
  }

  return {
    discardOnEntry: taskEntry === "cancel",
    resumeOnEntry: taskEntry === "resume",
    clearTaskEntry: () => setTaskEntry(null),
    gamePreset,
    setGamePreset,
    clearGamePreset,
    openAssessment,
    studyDailyGroup,
    openStudy,
  };
}
