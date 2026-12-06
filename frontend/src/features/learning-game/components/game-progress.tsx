import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDesktopViewport } from "@/shared/hooks/use-desktop-viewport";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Progress } from "@/shared/ui/progress";
import { Stepper, StepperIndicator, StepperItem } from "@/shared/ui/stepper";
import { gameProgress, type ProgressInput } from "../model/game-progress";
import { type GameSession, phaseLabels } from "../model/game-session";

export function GameProgress({ session }: { session: GameSession }) {
  return (
    <GameProgressView
      progress={{
        total: session.words.length,
        batchSize: session.batchSize,
        phase: session.phase,
        group: session.groupIndex + 1,
        done: session.stageCompleted,
        groupMatching: session.groupMatching,
        finalMatching: session.version === 3,
      }}
    />
  );
}

export function GameProgressView({ progress }: { progress: ProgressInput }) {
  const { t } = useTranslation();
  const { groups, final, active, percent } = gameProgress(progress);
  const desktop = useDesktopViewport();
  const finalSteps = final && progress.finalMatching;
  const desktopMatchingFinal = desktop && finalSteps && progress.phase === "final-matching";
  const steps = t("game.progressSteps", { returnObjects: true }) as string[];
  const labels = [steps[0], ...(progress.groupMatching ? [steps[1]] : []), ...steps.slice(2)];
  return (
    <div
      id="game-progress"
      className={cn("lesson-progress", finalSteps ? "space-y-2.5" : "space-y-3")}
    >
      <div className="lesson-progress-meta flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-atlas-navy">
          {final ? (
            <>
              <span className="lesson-progress-full-final">{t("game.allWordsAssessment")}</span>
              <span className="lesson-progress-short-final">{labels.at(-1)}</span>
            </>
          ) : (
            t("game.group", { current: progress.group, count: groups })
          )}
          <span className="lesson-progress-word-count ml-2 font-normal text-slate-500">
            {t("game.taskCount", { count: progress.total })}
          </span>
        </span>
        <Badge variant="outline" aria-label={t("game.percent", { percent })}>
          <span className="lesson-progress-percent-full">{t("game.percent", { percent })}</span>
          <span className="lesson-progress-percent-short" aria-hidden="true">
            {t("game.percentValue", { percent })}
          </span>
        </Badge>
      </div>
      <Progress value={percent} aria-label={t("game.progressAria")} />
      {(!finalSteps || desktopMatchingFinal) && (
        <Stepper
          value={active + 1}
          aria-label={t("game.progressAria")}
          className={cn(
            "grid grid-flow-col auto-cols-fr gap-1 rounded-xl border border-border bg-card p-1.5",
          )}
          indicators={{ completed: <Check size={14} aria-hidden="true" /> }}
        >
          {labels.map((label, index) => (
            <StepperItem
              key={label}
              step={index + 1}
              aria-current={index === active ? "step" : undefined}
              className="min-w-0 flex-col justify-start gap-1.5 rounded-lg px-1 py-2 text-center text-[11px] leading-tight text-muted-foreground data-[state=active]:bg-atlas-blue-pale data-[state=active]:font-semibold data-[state=active]:text-foreground sm:text-xs"
            >
              <StepperIndicator className="bg-muted text-muted-foreground data-[state=active]:bg-atlas-navy data-[state=active]:text-background data-[state=completed]:bg-atlas-green-pale data-[state=completed]:text-[var(--atlas-step-complete)]">
                {index + 1}
              </StepperIndicator>
              <span className="lesson-step-label max-w-full wrap-break-word">
                {index === labels.length - 1 ? (
                  <>
                    <span className="sm:hidden" aria-hidden="true">
                      {t("game.finalCompact")}
                    </span>
                    <span className="sr-only sm:not-sr-only">{label}</span>
                  </>
                ) : (
                  label
                )}
              </span>
            </StepperItem>
          ))}
        </Stepper>
      )}
      {final && progress.finalMatching && (
        <ol
          className={cn(
            "lesson-final-steps text-xs",
            desktopMatchingFinal
              ? "flex flex-wrap justify-center gap-2"
              : "grid grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1",
          )}
          aria-label={t("game.finalAria")}
        >
          {["final-matching", "final-meaning", "final-context"].map((phase, index) => (
            <li
              key={phase}
              aria-current={progress.phase === phase ? "step" : undefined}
              className={cn(
                desktopMatchingFinal
                  ? "rounded-full px-3 py-1.5"
                  : "min-w-0 rounded-lg px-1.5 py-2 text-center leading-tight sm:px-3",
                progress.phase === phase
                  ? "bg-atlas-navy font-semibold text-background"
                  : desktopMatchingFinal
                    ? "bg-white text-slate-500"
                    : "text-muted-foreground",
              )}
            >
              <span>{index + 1}</span>
              <span className="lesson-final-step-label">
                {desktop ? ". " : " \u00b7 "}
                {(t("game.finalSteps", { returnObjects: true }) as string[])[index]}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="sr-only">
        {t(`game.phases.${progress.phase}`, { defaultValue: phaseLabels[progress.phase] })}
      </p>
    </div>
  );
}
