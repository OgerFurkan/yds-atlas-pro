import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/shared/api/api-client";
import type { Notify } from "@/shared/lib/notify";
import { studyPlanTimeoutMs } from "../api/study-day-plan-api";
import type { DailyGroup } from "../model/daily-groups";
import type { useAccountPlan } from "./use-account-plan";

export function useLibraryStudyStart(
  cloud: ReturnType<typeof useAccountPlan> | null,
  onStudyGroup: (group: DailyGroup, dayStudy?: boolean) => void,
  onNotify: Notify,
) {
  const { t } = useTranslation();
  const [planReviewOpen, setPlanReviewOpen] = useState(false);
  const [startingStudy, setStartingStudy] = useState(false);
  const studyStart = useRef<AbortController | null>(null);
  useEffect(() => () => studyStart.current?.abort(), []);
  function cancelStudyStart() {
    studyStart.current?.abort();
    studyStart.current = null;
    setStartingStudy(false);
  }

  async function startStudy(group: DailyGroup, dayStudy?: boolean) {
    if (!cloud || !dayStudy) {
      onStudyGroup(group, dayStudy);
      return true;
    }
    if (studyStart.current || cloud.busy) return false;
    const operation = new AbortController();
    const signal = AbortSignal.any([operation.signal, AbortSignal.timeout(studyPlanTimeoutMs)]);
    studyStart.current = operation;
    setStartingStudy(true);
    try {
      const result = await cloud.ensureStudyDay(
        group.day,
        group.playableWords.map(({ id }) => id),
        signal,
      );
      signal.throwIfAborted();
      if (result === "review") {
        setPlanReviewOpen(true);
        return true;
      }
      if (result === "changed") {
        onNotify.error(t("library.daily.studyPicker.planChanged"));
        return false;
      }
      onStudyGroup(group, dayStudy);
      return true;
    } catch (error) {
      if (!operation.signal.aborted)
        onNotify.error(
          t(
            error instanceof ApiError && error.code === "PLAN_CONFLICT"
              ? "library.daily.studyPicker.planChanged"
              : signal.aborted || (error instanceof ApiError && error.status === 408)
                ? "library.daily.studyPicker.planTimedOut"
                : "library.daily.studyPicker.planSaveFailed",
          ),
        );
      return false;
    } finally {
      if (studyStart.current === operation) {
        studyStart.current = null;
        if (!operation.signal.aborted) setStartingStudy(false);
      }
    }
  }
  return { planReviewOpen, setPlanReviewOpen, startingStudy, startStudy, cancelStudyStart };
}
