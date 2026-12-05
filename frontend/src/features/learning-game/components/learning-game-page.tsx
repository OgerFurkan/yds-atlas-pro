import { studyExamples } from "@yds-atlas/shared/game-engine";
import { useEffect, useEffectEvent, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { isDayStudyReady, missingStudyContent } from "@/features/word-library/model/daily-groups";
import { Button } from "@/shared/ui/button";
import { useLearningSession } from "../hooks/use-learning-session";
import { useLearningTutorial } from "../hooks/use-learning-tutorial";
import type { useOnlineAssessment } from "../hooks/use-online-assessment";
import type { useResponsiveStudy } from "../hooks/use-responsive-study";
import type { useTrainingFlow } from "../hooks/use-training-flow";
import { readSession } from "../model/game-storage";
import { createTask, type LearningGamePageProps } from "../model/learning-task";
import { DayTaskStart } from "./day-task-start";
import { GameResults } from "./game-results";
import { GameSetup } from "./game-setup";
import { LocalGamePlay } from "./local-game-play";
import { OnlineAssessmentEntry } from "./online-assessment-entry";
import { TaskDiscardDialog } from "./task-discard-dialog";

export function LearningGamePage({
  onlineOwner,
  online,
  discardOnEntry,
  resumeOnEntry,
  onDiscardEntryHandled,
  onOnlineFinished,
  words,
  onBack,
  onNotify,
  onOpenLibrary,
  onAddMany,
  onApplyScores,
  listWords,
  preset,
  onPresetHandled,
  onPersistSession,
  onReloadLegacySession,
  onCompleteSession,
}: LearningGamePageProps & {
  online: ReturnType<typeof useOnlineAssessment> & {
    responsive?: ReturnType<typeof useResponsiveStudy>;
    training?: ReturnType<typeof useTrainingFlow>;
  };
  discardOnEntry: boolean;
  resumeOnEntry: boolean;
  onDiscardEntryHandled: () => void;
}) {
  const { t } = useTranslation();
  const wantsOnline = !!onlineOwner && !online.practice;
  const modeSwitch = onlineOwner && (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">{t("setup.mode")}</legend>
      <div className="grid max-w-xl grid-cols-2 gap-2">
        {([false, true] as const).map((practice) => (
          <Button
            key={String(practice)}
            variant={online.practice === practice ? "default" : "outline"}
            className="min-w-0 whitespace-normal px-2 text-center"
            aria-pressed={online.practice === practice}
            onClick={() => online.setPractice(practice)}
          >
            {t(practice ? "setup.practice" : "setup.ranked")}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {t(online.practice ? "setup.practiceHint" : "setup.rankedHint")}
      </p>
    </fieldset>
  );
  const presetWords = useMemo(() => {
    if (!preset) return [];
    const ids = new Set(preset.wordIds);
    const eligible = words.filter(
      (word) =>
        ids.has(word.id) &&
        (preset.dayStudy ? !missingStudyContent(word).length : isDayStudyReady(word)),
    );
    return preset.dayStudy
      ? eligible.map((word) => ({ ...word, examples: studyExamples(word) }))
      : eligible;
  }, [preset, words]);

  const {
    session,
    saved,
    discarding,
    discardTarget,
    discardError,
    discardTrigger,
    saving,
    practiceResult,
    error,
    syncError,
    retryingSync,
    commit,
    retrySync,
    requestDiscard,
    discardSavedTask,
    saveResults,
    setDiscardTarget,
    setSession,
    setSaved,
  } = useLearningSession({
    onlineOwner,
    resumeOnEntry,
    preset,
    presetWords,
    onPersistSession,
    onReloadLegacySession,
    onPresetHandled,
    onNotify,
    onCompleteSession,
    onApplyScores,
  });
  const activeOnline = online.view?.status === "active";
  const appliedDayPreset = useRef<typeof preset | null>(null);
  const launchSelectedDay = useEffectEvent((day: number, ready: typeof presetWords) => {
    void online.start(ready, 5, day, true);
  });
  useEffect(() => {
    if (
      !preset?.dayStudy ||
      discardOnEntry ||
      appliedDayPreset.current === preset ||
      !wantsOnline ||
      !online.checked ||
      online.busy ||
      online.error ||
      online.view ||
      session ||
      (saved && !saved.saved) ||
      !presetWords.length
    )
      return;
    appliedDayPreset.current = preset;
    launchSelectedDay(preset.day, presetWords);
  }, [
    preset,
    discardOnEntry,
    wantsOnline,
    online.checked,
    online.busy,
    online.error,
    online.view,
    saved,
    session,
    presetWords,
  ]);
  const entryTarget =
    discardOnEntry && !activeOnline && saved && !saved.saved && saved.phase !== "complete"
      ? saved
      : null;
  const requestedDiscard = discardTarget ?? entryTarget;
  const { tutorial, nextGuide, guide } = useLearningTutorial(session, commit);
  const discardDialog = (
    <TaskDiscardDialog
      open={requestedDiscard !== null}
      discarding={discarding}
      discardError={discardError}
      discardTrigger={discardTrigger}
      onClose={() => {
        setDiscardTarget(null);
        if (discardOnEntry) onDiscardEntryHandled();
      }}
      onDiscard={() =>
        void discardSavedTask(requestedDiscard).then((discarded) => {
          if (discarded && discardOnEntry) onDiscardEntryHandled();
        })
      }
    />
  );

  if (!session && wantsOnline && (online.error || online.view || online.busy))
    return (
      <OnlineAssessmentEntry
        online={online}
        ownedWords={words}
        cancelOnEntry={discardOnEntry && activeOnline}
        onCancelEntryHandled={onDiscardEntryHandled}
        onPresetHandled={onPresetHandled}
        onOnlineFinished={onOnlineFinished}
        onBack={onBack}
        onNotify={onNotify}
      />
    );
  if (!session && preset)
    return (
      <DayTaskStart
        day={preset.day}
        saved={saved}
        discarding={discarding}
        wordCount={presetWords.length}
        modeSwitch={modeSwitch}
        onResume={() => setSession(saved)}
        requestDiscard={requestDiscard}
        onStart={() =>
          wantsOnline
            ? void online.start(presetWords, 5, preset.day, preset.dayStudy ? true : undefined)
            : void commit({
                ...createTask(presetWords, 5, !!onPersistSession && !online.practice),
                day: preset.day,
                localPractice: online.practice ? true : undefined,
              })
        }
        onOpenLibrary={onOpenLibrary}
        discardDialog={discardDialog}
      />
    );
  if (!session)
    return (
      <>
        <GameSetup
          words={words}
          saved={saved}
          modeSwitch={modeSwitch}
          pauseMessage={
            online.practice || !onPersistSession
              ? "setup.localPauseNotice"
              : "setup.accountPauseNotice"
          }
          listWords={listWords}
          onStart={(chosen, batch) =>
            wantsOnline
              ? online.start(chosen, batch)
              : commit({
                  ...createTask(chosen, batch, !!onPersistSession && !online.practice),
                  localPractice: online.practice ? true : undefined,
                })
          }
          onResume={() => {
            if (saved) setSession(saved);
          }}
          discarding={discarding}
          onDiscard={requestDiscard}
          onTutorial={tutorial}
          onAddMany={onAddMany}
          onOpenLibrary={onOpenLibrary}
        />
        {discardDialog}
      </>
    );
  if (session.phase === "complete")
    return (
      <GameResults
        session={session}
        practiceOnly={
          !!session.localPractice ||
          !onCompleteSession ||
          !!onlineOwner ||
          practiceResult ||
          !session.assessmentActions
        }
        saving={saving}
        error={error}
        onSave={() => void saveResults()}
        onBack={() => {
          setSession(null);
          setSaved(readSession());
        }}
      />
    );

  return (
    <LocalGamePlay
      session={session}
      saved={saved}
      guide={guide}
      nextGuide={nextGuide}
      tutorial={tutorial}
      onBack={onBack}
      leaveSession={() => setSession(null)}
      onNotify={onNotify}
      requestDiscard={requestDiscard}
      syncError={syncError}
      retryingSync={retryingSync}
      retrySync={retrySync}
      commit={commit}
      discardDialog={discardDialog}
    />
  );
}
