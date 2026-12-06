import { getWordGroup, type WordEntry } from "@yds-atlas/shared";
import { studyExampleGaps } from "@yds-atlas/shared/game-engine";
import { Brain, Layers, ListChecks, Play, Target } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Progress } from "@/shared/ui/progress";
import type { useDayStudy } from "../hooks/use-day-study";
import { type DailyGroup, missingStudyContent, type OpenStudyTask } from "../model/daily-groups";
import { OpenStudyNotice } from "./open-study-notice";

const scopes = [
  { id: "remaining", icon: Target, color: "text-atlas-accent" },
  { id: "all", icon: Layers, color: "text-atlas-blue" },
  { id: "hard", icon: Brain, color: "text-primary" },
  { id: "custom", icon: ListChecks, color: "text-atlas-green" },
] as const;
type Scope = (typeof scopes)[number]["id"];

export function DayStudyDialog({
  group,
  study,
  accountId,
  canRestudy,
  busy,
  starting,
  blocked,
  onClose,
  onStart,
  openStudy,
  draftConflict,
  onEdit,
  activity,
}: {
  group: DailyGroup;
  study: ReturnType<typeof useDayStudy>;
  accountId: string | null;
  canRestudy: boolean;
  busy: boolean;
  starting: boolean;
  blocked: boolean;
  onClose: () => void;
  onStart: (selected: WordEntry[]) => void;
  openStudy?: OpenStudyTask;
  draftConflict?: boolean;
  onEdit: (word: WordEntry) => void;
  activity?: ReactNode;
}) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<Scope>(group.learned === group.total ? "all" : "remaining");
  const [selection, setSelection] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const text = (key: string, values?: { count?: number; day?: number }) =>
    t(`library.daily.studyPicker.${key}`, values ?? {});
  const label = (word: WordEntry) =>
    [...missingStudyContent(word).filter((item) => item !== "examples"), ...studyExampleGaps(word)]
      .map((item) => t(`library.daily.manage.wordStudyGap_${item}`))
      .join(" · ");
  const remaining = group.words.filter((word) => getWordGroup(word.score) !== "learned");
  const all = canRestudy ? group.words : remaining;
  const wordsByScope = {
    remaining,
    all,
    hard: remaining.filter((word) => {
      const status = getWordGroup(word.score);
      return status === "hard" || status === "review";
    }),
    custom: all.filter((word) => selection.includes(word.id)),
  };
  const chosen = wordsByScope[scope];
  const ready = chosen.filter((word) => !missingStudyContent(word).length);
  const gaps = chosen.filter((word) => missingStudyContent(word).length);
  const visible = all.filter((word) =>
    [word.word, ...word.meanings].some((value) =>
      value.toLocaleLowerCase("tr").includes(search.trim().toLocaleLowerCase("tr")),
    ),
  );
  const editable = gaps.filter((word) => !word.lexicon);
  const note = draftConflict ? "draftConflict" : "history";
  const checking = blocked && !openStudy && !draftConflict;
  const status = starting ? "savingPlan" : checking ? "checking" : note;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-study-picker
        className="flex w-[min(536px,calc(100vw-32px))] flex-col overflow-hidden border-[var(--atlas-ui-border)] bg-[var(--atlas-ui-surface)] text-[color:var(--atlas-ui-fg)] max-sm:w-full"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(`daily-day-${group.day}-study`)?.focus();
        }}
      >
        <header className="shrink-0 px-5 pb-2 pt-3 pr-14 sm:px-6 sm:pb-3 sm:pt-4 sm:pr-16">
          <div
            aria-hidden="true"
            className="mx-auto mb-2 h-1 w-8 rounded-full bg-border sm:hidden"
          />
          <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-[color:var(--atlas-ui-accent)]">
            {text("eyebrow", { day: group.day })}
          </p>
          <DialogTitle className="mt-1 text-2xl tracking-tight">{text("title")}</DialogTitle>
          <DialogDescription>{text("description")}</DialogDescription>
        </header>

        <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-5 pb-4 sm:px-6">
          {activity}
          {openStudy && <OpenStudyNotice study={openStudy} onClose={onClose} />}
          <section className="space-y-1.5 rounded-xl border border-[var(--atlas-ui-border)] bg-[var(--atlas-ui-hover)] p-3 sm:space-y-2 sm:p-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{text("progress")}</span>
              <strong className="tabular-nums">
                {group.learned} / {group.total}
              </strong>
            </div>
            <Progress
              aria-label={text("progress")}
              value={Math.round(group.progress * 100)}
              className="h-1.5 bg-[var(--atlas-ui-track)] [&_[data-slot=progress-indicator]]:bg-[var(--atlas-ui-success)]"
            />
            <div className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
              <span>{text("learned", { count: group.learned })}</span>
              <span>{text("left", { count: remaining.length })}</span>
              <span>
                {text("ready", {
                  count: all.filter((word) => !missingStudyContent(word).length).length,
                })}
              </span>
            </div>
          </section>

          <fieldset className="min-w-0 space-y-1.5 sm:space-y-2">
            <legend className="sr-only">{text("description")}</legend>
            {scopes.map(({ id, icon: Icon, color }) => {
              const unavailable = id !== "custom" && !wordsByScope[id].length;
              return (
                <label
                  key={id}
                  className={cn(
                    "grid min-h-14 grid-cols-[2.125rem_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-[var(--atlas-ui-border)] px-2.5 py-1.5 transition-colors sm:gap-3 sm:px-3 sm:py-2.5",
                    id === scope &&
                      "border-[var(--atlas-ui-focus)] bg-[var(--atlas-ui-accent-soft)]",
                    unavailable ? "opacity-60" : "cursor-pointer hover:border-ring",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-[2.125rem] place-items-center rounded-lg border border-border bg-muted/60",
                      color,
                    )}
                  >
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <strong className="block text-sm leading-tight">{text(id)}</strong>
                    <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                      {text(
                        id === "remaining" && unavailable
                          ? "completed"
                          : id === "all" && !canRestudy
                            ? "legacyAllHint"
                            : `${id}Hint`,
                      )}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground sm:gap-2">
                    {id !== "custom" && text("wordCount", { count: wordsByScope[id].length })}
                    <input
                      type="radio"
                      name="daily-study-scope"
                      aria-label={text(id)}
                      disabled={unavailable || busy}
                      checked={id === scope}
                      onChange={() => setScope(id)}
                      className="size-4 accent-[var(--atlas-ui-focus)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--atlas-ui-focus)]"
                    />
                  </span>
                </label>
              );
            })}
          </fieldset>

          {scope === "custom" && (
            <section className="space-y-2 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm">{text("custom")}</strong>
                <span className="text-xs text-muted-foreground" aria-live="polite">
                  {text("selected", { count: chosen.length })}
                </span>
              </div>
              <Input
                type="search"
                aria-label={text("search")}
                placeholder={text("search")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() => setSelection(all.map((word) => word.id))}
                >
                  {text("selectAll")}
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setSelection([])}>
                  {text("clear")}
                </Button>
              </div>
              {visible.map((word) => (
                <label
                  key={word.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 border-t border-border py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={selection.includes(word.id)}
                    className="size-4 shrink-0 accent-primary"
                    onChange={(event) =>
                      setSelection(
                        event.target.checked
                          ? [...selection, word.id]
                          : selection.filter((id) => id !== word.id),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1 break-words font-medium">
                    {word.word}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {label(word) || text("readyShort")}
                    </span>
                  </span>
                  <span className="text-right text-xs text-muted-foreground">
                    {text(`status_${getWordGroup(word.score)}`)}
                  </span>
                </label>
              ))}
              {!visible.length && (
                <p className="text-sm text-muted-foreground">{text("noResults")}</p>
              )}
            </section>
          )}

          {!!gaps.length && (
            <section className="space-y-2 rounded-xl border border-primary/55 bg-primary/8 p-3 text-sm">
              <details>
                <summary className="cursor-pointer font-semibold focus-visible:outline-ring">
                  {text("missing", { count: gaps.length })}
                </summary>
                <p className="my-2 text-xs text-muted-foreground">{text("missingHint")}</p>
                <ul className="space-y-1">
                  {gaps.map((word) => (
                    <li key={word.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 break-words">
                        {word.word} · {label(word)}
                      </span>
                      {!word.lexicon && (
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          disabled={busy}
                          aria-label={t("library.daily.manage.editWord", { word: word.word })}
                          onClick={() => onEdit(word)}
                        >
                          {text("edit")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
              {accountId && editable.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {([false, true] as const).map((allowGeneration) => {
                    const action = allowGeneration
                      ? "library.daily.manage.completeMissing"
                      : "library.daily.manage.completeFromShared";
                    return (
                      <Button
                        key={action}
                        size="sm"
                        variant="outline"
                        type="button"
                        disabled={busy || blocked}
                        onClick={() =>
                          void study.requestStudy(
                            group,
                            true,
                            true,
                            allowGeneration,
                            editable.map(({ id }) => id),
                          )
                        }
                      >
                        {t(action, { count: editable.length })}
                      </Button>
                    );
                  })}
                </div>
              )}
              {accountId &&
                scope === "remaining" &&
                ready.length === 0 &&
                study.stateFor(group) === "prepare" && (
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    disabled={busy || blocked}
                    aria-label={t("library.daily.manage.prepareCardAria", { day: group.day })}
                    onClick={() => void study.requestStudy(group)}
                  >
                    {t("library.daily.manage.prepareStudy")}
                  </Button>
                )}
            </section>
          )}
        </div>

        <footer className="shrink-0 space-y-2 border-t border-[var(--atlas-ui-border)] bg-[var(--atlas-ui-surface)] px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-3 sm:pb-4">
          <p className="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
            {text(status)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" type="button" onClick={onClose}>
              {t("library.daily.manage.confirmCancel")}
            </Button>
            {!openStudy && (
              <Button
                type="button"
                disabled={busy || blocked || !ready.length}
                className="min-h-11 flex-1 whitespace-normal bg-[var(--atlas-ui-primary)] text-[color:var(--atlas-ui-primary-fg)] hover:bg-[var(--atlas-ui-primary-hover)] focus-visible:ring-[var(--atlas-ui-focus)]"
                onClick={() => onStart(ready)}
              >
                <Play size={16} aria-hidden="true" />
                {text(
                  !chosen.length
                    ? "selectWords"
                    : !ready.length
                      ? "needContent"
                      : gaps.length
                        ? "startReady"
                        : "start",
                  { count: ready.length },
                )}
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
