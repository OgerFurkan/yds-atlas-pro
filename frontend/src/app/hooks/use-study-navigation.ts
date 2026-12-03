import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { useOnlineAssessment } from "@/features/learning-game/hooks/use-online-assessment";
import { hasActiveLocalGame, readSession } from "@/features/learning-game/task-storage";
import type { DailyGroup, DailyGroupPreset } from "@/features/word-library/model/daily-groups";
import type { Notify } from "@/shared/lib/notify";

export function useStudyNavigation(
  online: ReturnType<typeof useOnlineAssessment>,
  navigate: (screen: "game") => void,
  notify: Notify,
) {
  const { t } = useTranslation();
  const [discardOnEntry, setDiscardOnEntry] = useState(false);
  const [gamePreset, setGamePreset] = useState<DailyGroupPreset | null>(null);
  const clearGamePreset = useCallback(() => setGamePreset(null), []);

  function openAssessment(discard: boolean) {
    setDiscardOnEntry(discard);
    setGamePreset(null);
    if (online.view?.status === "active") online.setPractice(false);
    navigate("game");
  }

  function studyDailyGroup(group: DailyGroup, dayStudy = false) {
    if (hasActiveLocalGame()) {
      notify.info(t("taskIntro.chooseSavedTask"));
      if (!readSession()) return;
    }
    setDiscardOnEntry(false);
    setGamePreset({
      day: group.day,
      wordIds: group.playableWords.map((word) => word.id),
      dayStudy,
    });
    if (dayStudy) online.setPractice(false);
    navigate("game");
  }

  const saved = readSession();
  const canResume =
    online.view?.status === "active" ||
    Boolean(saved && !saved.saved && !saved.discarded && saved.phase !== "complete");
  function resumeDailyStudy(group: DailyGroup, dayStudy: boolean = false) {
    if (online.view?.status === "active" || !group.playable) openAssessment(false);
    else studyDailyGroup(group, dayStudy);
  }

  return {
    discardOnEntry,
    setDiscardOnEntry,
    gamePreset,
    setGamePreset,
    clearGamePreset,
    openAssessment,
    studyDailyGroup,
    resumeDailyStudy: canResume ? resumeDailyStudy : undefined,
  };
}
