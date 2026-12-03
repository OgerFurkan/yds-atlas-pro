import { ArrowUpRight, CircleHelp, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";
import { Progress } from "@/shared/ui/progress";
import { Spinner } from "@/shared/ui/spinner";
import { type DailyGroup, missingStudyContent, reviewableWords } from "../model/daily-groups";
import type { DayStudyState } from "../model/day-study-state";
import { DayStudyButton, DayStudyStatusText } from "./day-study-action";

export function DailyGroupCard({
  group,
  targetSize,
  onOpen,
  onStudy,
  onReview,
  onClear,
  busy,
  studyState,
  healthIssue,
  onComplete,
  canCompleteContent,
  preparationProgress,
  preparationNotice,
}: {
  group: DailyGroup;
  targetSize: number;
  onOpen: (day: number) => void;
  onStudy: (group: DailyGroup) => void;
  onReview: (group: DailyGroup) => void;
  onClear: (day: number) => void;
  busy: boolean;
  studyState: DayStudyState;
  healthIssue?: string;
  onComplete?: (group: DailyGroup) => void;
  canCompleteContent: boolean;
  preparationProgress?: { ready: number; total: number };
  preparationNotice?: string;
}) {
  const { t, i18n } = useTranslation();
  const statusId = useId();
  const missing = group.words.map(missingStudyContent).filter((fields) => fields.length);
  const empty = group.total === 0;
  const done = !empty && group.learned === group.total;
  const day = i18n.language.startsWith("tr")
    ? group.day + ". Gün"
    : t("library.daily.manage.dayCardLabel", { day: group.day });
  const remaining = group.total - group.learned;
  const progress = preparationProgress ?? { ready: group.playable, total: remaining };
  const available = t("library.daily.manage.preparedCount", progress);
  return (
    <article
      data-day-card={group.day}
      data-day-state={preparationProgress ? "preparing" : studyState}
      className={cn(
        "relative isolate grid h-[17rem] min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] rounded-2xl border border-border bg-card text-card-foreground transition-colors",
        empty ? "border-dashed bg-card/45" : "hover:border-ring/55",
      )}
    >
      <header className="flex min-w-0 items-center justify-between gap-3 px-4 pt-3">
        <button
          id={"daily-day-" + group.day + "-open"}
          type="button"
          disabled={busy}
          onClick={() => onOpen(group.day)}
          aria-haspopup="dialog"
          aria-label={t(
            empty ? "library.daily.manage.emptyCardAria" : "library.daily.manage.filledCardAria",
            { day: group.day, count: group.total },
          )}
          className="flex min-h-10 min-w-0 items-center gap-2 rounded-md text-left font-semibold tracking-tight hover:text-atlas-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {day}{" "}
          <ArrowUpRight size={15} aria-hidden="true" className="shrink-0 text-muted-foreground" />
          {!busy && (
            <span aria-hidden="true" className="absolute inset-0 z-10 cursor-pointer rounded-2xl" />
          )}
        </button>
        {!empty && (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {t("library.daily.manage.wordTarget", { count: group.total, target: targetSize })}
          </span>
        )}
        {!empty && (
          <Button
            id={"daily-day-" + group.day + "-remove"}
            size="icon"
            variant="ghost"
            aria-label={t("library.daily.manage.clearDayTitle", { day: group.day })}
            className="relative z-20 size-10 shrink-0 text-muted-foreground hover:text-destructive"
            disabled={busy}
            onClick={() => onClear(group.day)}
          >
            <Trash2 size={15} aria-hidden="true" />
          </Button>
        )}
      </header>

      <div className="min-w-0 px-4 pt-2">
        {empty ? (
          <p className="pt-3 text-sm leading-6 text-muted-foreground">
            {t("library.daily.manage.addToEmptyCard")}
          </p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[1.6rem] font-semibold leading-tight tracking-tight tabular-nums">
                <NumberTicker value={group.learned} locale={i18n.language} changesOnly />
                <span className="text-sm font-medium text-muted-foreground">
                  {" / "}
                  <NumberTicker value={group.total} locale={i18n.language} changesOnly />
                </span>
              </div>
              <span className="text-right text-xs text-muted-foreground">
                {t(done ? "library.daily.manage.completed" : "library.daily.manage.learnedWord")}
              </span>
            </div>
            <Progress
              value={Math.round(group.progress * 100)}
              aria-label={t("library.daily.manage.learnedWord")}
              className="mt-2 h-1.5"
            />
            <p className="mt-2 truncate text-xs text-muted-foreground">
              {group.words
                .slice(0, 4)
                .map(({ word }) => word)
                .join(" · ")}
              {group.total > 4 ? " · +" + (group.total - 4) : ""}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <span>{t("library.daily.manage.hardCount", { count: group.hard })}</span>
              <span>{t("library.daily.manage.reviewCount", { count: group.review })}</span>
            </div>
          </>
        )}
      </div>

      <footer className="min-w-0 space-y-2 border-t border-border px-4 py-3">
        {empty ? (
          <Button
            variant="outline"
            className="relative z-20 min-h-10 w-full"
            disabled={busy}
            onClick={() => onOpen(group.day)}
          >
            <Plus size={15} aria-hidden="true" />
            {t("library.daily.manage.addToEmptyCard")}
          </Button>
        ) : (
          <>
            <div className="flex h-7 min-w-0 items-center justify-between gap-2">
              <span id={statusId} className="sr-only">
                <DayStudyStatusText group={group} state={studyState} issue={healthIssue} />
              </span>
              {studyState === "ready" && !preparationNotice && !preparationProgress ? (
                <span className="truncate text-xs font-semibold text-atlas-green">{available}</span>
              ) : (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-describedby={statusId}
                      className="relative z-20 inline-flex min-w-0 items-center gap-1.5 rounded-md py-1 text-xs font-semibold text-atlas-navy focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {preparationProgress ? (
                        <Spinner aria-hidden="true" />
                      ) : (
                        <CircleHelp size={14} aria-hidden="true" />
                      )}
                      <span className="truncate">{available}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    sideOffset={8}
                    className="max-h-[min(60dvh,22rem)] w-[min(20rem,calc(100vw-2rem))] overflow-auto text-sm"
                  >
                    <DayStudyStatusText group={group} state={studyState} issue={healthIssue} />
                    {preparationNotice && (
                      <p
                        role="status"
                        className="mt-2 whitespace-pre-wrap break-words text-muted-foreground"
                      >
                        {preparationNotice}
                      </p>
                    )}
                    {missing.length > 0 && (
                      <p className="mt-2 text-muted-foreground">
                        {t("library.daily.manage.missingContent", {
                          meanings: missing.filter((fields) => fields.includes("meaning")).length,
                          examples: missing.filter((fields) => fields.includes("examples")).length,
                        })}
                      </p>
                    )}
                  </PopoverContent>
                </Popover>
              )}
              {canCompleteContent && missing.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  className="relative z-20 min-w-0 shrink px-1 text-xs"
                  onClick={() => onComplete?.(group)}
                >
                  <span className="truncate">
                    {t("library.daily.manage.completeMissing", { count: missing.length })}
                  </span>
                </Button>
              )}
            </div>
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <DayStudyButton
                state={studyState}
                day={group.day}
                describe={statusId}
                size="sm"
                disabled={busy}
                className="relative z-20 min-h-10 min-w-0 whitespace-normal px-2 text-xs disabled:pointer-events-auto"
                onClick={() => onStudy(group)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !reviewableWords(group).length}
                className="relative z-20 min-h-10 min-w-0 whitespace-normal px-2 text-xs disabled:pointer-events-auto"
                aria-label={t("library.daily.manage.reviewCardAria", { day: group.day })}
                onClick={() => onReview(group)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                {t("library.daily.manage.review")}
              </Button>
            </div>
          </>
        )}
      </footer>
    </article>
  );
}
