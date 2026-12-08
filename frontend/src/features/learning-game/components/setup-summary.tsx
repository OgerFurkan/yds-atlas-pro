import { ArrowRight, CalendarCheck2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AiFillProgress } from "@/features/word-library/components/ai-fill-progress";
import type { WordFillProgress } from "@/features/word-library/model/prepare-word-inputs";
import { Button } from "@/shared/ui/button";
import type { GameSession } from "../model/game-session";
import { taskGroupCount } from "../model/game-setup";

export function SetupSummary({
  target,
  candidateCount,
  batch,
  busy,
  progress,
  saved,
  pauseMessage,
  onStart,
}: {
  target: number;
  candidateCount: number;
  batch: 5 | 10;
  busy: boolean;
  progress?: WordFillProgress | null;
  saved: GameSession | null;
  pauseMessage: "setup.localPauseNotice" | "setup.accountPauseNotice";
  onStart: (short?: boolean) => void;
}) {
  const { t } = useTranslation();
  const groups = taskGroupCount(target, candidateCount, batch);
  const planned = Math.min(target, candidateCount);
  const needsDecision = Boolean(saved && !saved.saved);
  return (
    <aside
      id="task-summary"
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <div className="flex items-center gap-2">
        <CalendarCheck2 size={21} className="text-atlas-orange" />
        <h2 className="text-lg font-semibold text-atlas-navy">{t("setup.summary")}</h2>
      </div>
      <dl className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm tabular-nums">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("setup.taskTarget")}</dt>
          <dd className="font-semibold text-atlas-navy">
            {target} {t("library.word", { count: target })}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("setup.readyCount")}</dt>
          <dd className="font-semibold text-atlas-navy">{candidateCount}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("setup.wordsSelected")}</dt>
          <dd className="font-semibold text-atlas-navy">{planned}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t("setup.batchLabel")}</dt>
          <dd className="text-right font-semibold text-atlas-navy">
            {groups} {t("setup.groups", { count: batch })}
          </dd>
        </div>
      </dl>
      {progress && <AiFillProgress progress={progress} />}
      {candidateCount < target && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("setup.insufficient", { count: target - candidateCount })}
        </p>
      )}
      <Button
        id="task-start"
        className="w-full whitespace-normal px-3"
        disabled={busy || candidateCount === 0 || needsDecision}
        onClick={() => onStart(candidateCount < target)}
      >
        {busy
          ? t("setup.preparing")
          : candidateCount > 0 && candidateCount < target
            ? t("setup.shortTask", { count: candidateCount })
            : t("setup.startTask")}
        <ArrowRight size={17} />
      </Button>
      {needsDecision && (
        <p className="text-sm text-muted-foreground">{t("setup.savedBlocksStart")}</p>
      )}
      <p className="text-sm leading-relaxed text-muted-foreground">{t(pauseMessage)}</p>
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer text-sm font-medium">{t("setup.stageDetails")}</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          {(t("setup.stages", { returnObjects: true }) as string[][]).map(([title, text]) => (
            <li key={title}>
              <p className="font-medium">{title}</p>
              <p className="text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </details>
    </aside>
  );
}
