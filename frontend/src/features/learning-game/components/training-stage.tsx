import { makeQuestion } from "@yds-atlas/shared/game-engine";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { useTrainingFlow } from "../hooks/use-training-flow";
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
        <p>{t(`game.trainingSync.${flow.problem}`)}</p>
        {flow.problem !== "storage" && (
          <Button size="sm" variant="outline" onClick={() => void flow.retry()}>
            {t(`game.trainingSync.${flow.problem === "conflict" ? "current" : "retry"}`)}
          </Button>
        )}
      </div>
    );
  }
  return flow.awaitingFinal && !flow.cancelling ? (
    <p role="status" className="text-sm text-muted-foreground">
      {t("game.trainingSync.final")}
    </p>
  ) : null;
}

export function TrainingStage({ flow }: { flow: Flow }) {
  const session = flow.session;
  if (!session) return null;
  const next = () => flow.act({ kind: "next" });
  return (
    <GamePlay
      session={session}
      onlineTraining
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
      onConfidence={() => {}}
      onAnswer={(choice) => {
        const index = makeQuestion(session)?.choices.indexOf(choice) ?? -1;
        if (index >= 0) flow.act({ kind: "answer", index });
      }}
    />
  );
}
