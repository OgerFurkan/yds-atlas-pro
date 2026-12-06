import { getWordGroup } from "@yds-atlas/shared";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  LoaderCircle,
  RotateCw,
  Trophy,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AnimatedCircularProgressBar } from "@/shared/ui/animated-circular-progress-bar";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import { resultScore } from "../model/game-engine";
import type { GameSession } from "../model/game-session";

export function GameResults({
  session,
  practiceOnly,
  saving,
  error,
  onSave,
  onBack,
}: {
  session: GameSession;
  practiceOnly: boolean;
  saving: boolean;
  error: string;
  onSave: () => void;
  onBack: () => void;
}) {
  return (
    <GameResultsView
      words={session.words.map((word) => ({
        id: word.id,
        word: word.word,
        meanings: word.meanings,
        focusWord: word,
        score: resultScore(session, word),
      }))}
      totals={{ correct: session.finalCorrect, total: session.finalTotal }}
      tutorial={session.tutorial}
      saved={session.saved}
      practiceOnly={practiceOnly}
      saving={saving}
      error={error}
      onSave={onSave}
      onBack={onBack}
    />
  );
}

export function GameResultsView({
  words,
  totals,
  tutorial = false,
  saved,
  practiceOnly = false,
  saving = false,
  error,
  title,
  backLabel,
  onSave,
  onBack,
}: {
  words: {
    id: string;
    word: string;
    meanings: string[];
    focusWord?: GameSession["words"][number];
    score: number | null;
  }[];
  totals?: { total: number; correct: number };
  tutorial?: boolean;
  saved: boolean;
  practiceOnly?: boolean;
  saving?: boolean;
  error?: string;
  title?: string;
  backLabel?: string;
  onSave?: () => void;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const accuracy =
    (saved || tutorial) &&
    totals &&
    Number.isSafeInteger(totals.total) &&
    Number.isSafeInteger(totals.correct) &&
    totals.total > 0 &&
    totals.correct >= 0 &&
    totals.correct <= totals.total
      ? Math.round((totals.correct * 100) / totals.total)
      : null;
  const groups = [
    {
      id: "learned",
      label: t("game.groupResults.learned.0"),
      description: t("game.groupResults.learned.1"),
      icon: CheckCircle2,
      tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
    },
    {
      id: "review",
      label: t("game.groupResults.review.0"),
      description: t("game.groupResults.review.1"),
      icon: RotateCw,
      tone: "border-blue-200 bg-blue-50 text-sky-800",
    },
    {
      id: "hard",
      label: t("game.groupResults.hard.0"),
      description: t("game.groupResults.hard.1"),
      icon: Compass,
      tone: "border-orange-200 bg-orange-50 text-orange-800",
    },
  ];
  return (
    <section className="lesson-viewport lesson-results mx-auto max-w-4xl space-y-4">
      <div className="lesson-results-summary rounded-3xl border border-border bg-card px-4 py-5 text-center sm:p-7">
        <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-orange-50 text-orange-500">
          <Trophy size={34} />
        </span>
        <Badge variant="secondary" className="mt-5">
          {tutorial ? t("game.tutorialBadge") : t("game.dailyBadge")}
        </Badge>
        <h1 className="mt-4 font-display text-[clamp(2rem,5vw,3.2rem)] font-semibold leading-tight tracking-tight text-atlas-navy">
          {tutorial ? t("game.tutorialTitle") : (title ?? t("game.resultsTitle"))}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-7 text-slate-500">
          {totals &&
            t("game.wordsStudied", {
              count: words.length,
              total: totals.total,
              correct: totals.correct,
            })}
        </p>
        {accuracy !== null && (
          <div className="mx-auto mt-5 w-fit">
            <AnimatedCircularProgressBar value={accuracy} label={t("game.accuracy")} />
            <p aria-hidden="true" className="mt-1 text-xs text-muted-foreground">
              {t("game.accuracy")}
            </p>
          </div>
        )}
        {tutorial ? (
          <p className="mt-3 text-sm leading-7 text-slate-500">{t("game.tutorialDescription")}</p>
        ) : (
          <p
            role="status"
            className="mt-4 flex items-center justify-center gap-2 text-sm text-atlas-blue"
          >
            {saving ? (
              <>
                <LoaderCircle className="animate-spin" size={17} /> {t("game.saving")}
              </>
            ) : saved ? (
              <>
                <CheckCircle2 size={18} /> {t(practiceOnly ? "game.practiceSaved" : "game.saved")}
              </>
            ) : (
              t("game.pending")
            )}
          </p>
        )}
      </div>
      <div className="lesson-results-back flex justify-center">
        <Button disabled={saving || (!tutorial && !saved)} onClick={onBack}>
          {tutorial ? <BookOpen size={17} /> : <ArrowRight size={17} />}
          {backLabel ?? (tutorial ? t("game.prepareOwn") : t("game.prepareNew"))}
        </Button>
      </div>
      {!tutorial && (
        <div className="grid items-start gap-4 md:grid-cols-3">
          {groups.map((group) => {
            const groupedWords = words.filter(
              (word) => word.score !== null && getWordGroup(word.score) === group.id,
            );
            return (
              <article key={group.id} className="overflow-hidden rounded-xl border bg-card">
                <div className={`border-b p-4 ${group.tone}`}>
                  <div className="flex items-center justify-between">
                    <group.icon size={23} />
                    <strong className="text-2xl">
                      <NumberTicker value={groupedWords.length} locale={i18n.language} />
                    </strong>
                  </div>
                  <h2 className="mt-3 text-sm font-semibold">{group.label}</h2>
                  <p className="mt-1 text-xs leading-6">{group.description}</p>
                </div>
                <ul className="max-h-64 divide-y overflow-y-auto px-4">
                  {groupedWords.length ? (
                    groupedWords.map((word) => (
                      <li key={word.id} className="py-3">
                        <strong className="text-sm text-atlas-navy">
                          <SentenceWordTooltips
                            text={word.word}
                            focusWord={word.focusWord}
                            allowDuringGame
                          />
                        </strong>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          {word.meanings.join(", ")}
                        </p>
                      </li>
                    ))
                  ) : (
                    <li className="py-5 text-sm text-muted-foreground">{t("game.noGroupWords")}</li>
                  )}
                </ul>
              </article>
            );
          })}
        </div>
      )}
      {words.some(({ score }) => score === null) && (
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold">{t("game.scoreNotRecorded")}</h2>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {words
              .filter(({ score }) => score === null)
              .map((word) => (
                <li key={word.id}>
                  {word.word} · {word.meanings.join(", ")}
                </li>
              ))}
          </ul>
        </div>
      )}
      {error && onSave && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-7 text-red-800"
        >
          {error}
          <Button variant="outline" className="mt-3" onClick={onSave} disabled={saving}>
            <RotateCw size={16} /> {t("game.retrySave")}
          </Button>
        </div>
      )}
    </section>
  );
}
