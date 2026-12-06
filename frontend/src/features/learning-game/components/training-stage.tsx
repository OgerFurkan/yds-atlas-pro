import { maxTrainingBatchSize, type OnlineView } from "@yds-atlas/shared";
import { makeQuestion } from "@yds-atlas/shared/game-engine";
import { lessonContextQuestion } from "@yds-atlas/shared/training-engine";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { getStorageScope } from "@/shared/lib/storage-scope";
import { Button } from "@/shared/ui/button";
import { lookupLessonTurkish } from "@/shared/vocabulary/open-turkish-dictionary";
import type { useTrainingFlow } from "../hooks/use-training-flow";
import { readTrainingJournal } from "../model/training-journal";
import { GamePlay } from "./game-play";

type Flow = ReturnType<typeof useTrainingFlow>;

export function TrainingNotice({ flow }: { flow: Flow }) {
  const { t } = useTranslation();
  if (flow.problem) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
      >
        <p>{t(`game.trainingSync.${flow.problem === "receipt" ? "conflict" : flow.problem}`)}</p>
        {flow.problem !== "storage" && (
          <Button size="sm" variant="outline" onClick={() => void flow.retry()}>
            {t(`game.trainingSync.${flow.problem === "conflict" ? "current" : "retry"}`)}
          </Button>
        )}
      </div>
    );
  }
  return flow.awaitingFinal && !flow.session?.dailyFinal && !flow.cancelling ? (
    <p role="status" className="text-sm text-muted-foreground">
      {t("game.trainingSync.final")}
    </p>
  ) : null;
}

export function TrainingStage({
  flow,
  view,
}: {
  flow: Flow;
  view: Pick<OnlineView, "id" | "revision">;
}) {
  const { t } = useTranslation();
  const session = flow.session;
  const { id, revision } = view;
  const lessonLookup = useCallback(
    (word: string, signal: AbortSignal) => {
      const owner = getStorageScope();
      const question = session && lessonContextQuestion(session);
      if (!owner || !question) return Promise.reject(new Error("Dictionary context unavailable"));
      const journal = readTrainingJournal(owner, id);
      const steps = journal?.steps ?? [];
      if (journal?.cancel || steps.length > maxTrainingBatchSize)
        return Promise.reject(new Error("Dictionary context unavailable"));
      return lookupLessonTurkish(
        { session: id, revision: journal?.revision ?? revision, steps, question, word },
        owner,
        signal,
      );
    },
    [session, id, revision],
  );
  if (!session) return null;
  if (session.phase === "complete")
    return (
      <div className="space-y-2 rounded-2xl border border-border bg-card p-5" data-result-pending>
        <h1 className="font-display text-2xl font-semibold">{t("game.trainingSync.answered")}</h1>
        <p role="status">{t("game.trainingSync.confirmingScore")}</p>
      </div>
    );
  const next = () => flow.act({ kind: "next" }, session);
  return (
    <GamePlay
      session={session}
      onlineTraining
      lessonLookup={lessonLookup}
      busy={
        flow.awaitingFinal ||
        flow.cancelling ||
        flow.problem === "conflict" ||
        flow.problem === "storage"
      }
      onRemember={next}
      onNext={next}
      onMatchNext={next}
      onMatch={flow.match}
      onMatchRetry={() => flow.act({ kind: "retry" })}
      onConfidence={(value) => flow.act({ kind: "confidence", value }, session)}
      onAnswer={(choice) => {
        const index = makeQuestion(session)?.choices.indexOf(choice) ?? -1;
        if (index >= 0) flow.act({ kind: "answer", index }, session);
      }}
    />
  );
}
