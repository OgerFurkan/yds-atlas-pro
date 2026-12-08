import type { WordExample as Example, OnlineLesson } from "@yds-atlas/shared";
import { BookOpen, CheckCircle2, ChevronDown, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatWordType } from "@/features/word-library/model/word-normalization";
import { cn } from "@/shared/lib/utils";
import { PronunciationButtons } from "@/shared/ui/pronunciation-buttons";
import { WordCredit } from "@/shared/ui/word-credit";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import { WordExample } from "@/shared/vocabulary/word-example";

export function AnswerFeedback({ correct }: { correct: boolean }) {
  const { t } = useTranslation();
  const Icon = correct ? CheckCircle2 : XCircle;
  return (
    <div
      id="answer-feedback"
      className={cn(
        "flex min-h-7 items-center justify-center gap-1.5 text-sm",
        correct ? "text-emerald-900" : "text-red-900",
      )}
    >
      <Icon size={18} aria-hidden="true" className="shrink-0" />
      <strong>{t(correct ? "game.correct" : "game.answerIncorrectShort")}</strong>
    </div>
  );
}

export function AnswerExplanation({
  word,
  correct,
  context,
  example,
  selected,
  solution,
}: {
  word: OnlineLesson;
  correct: boolean;
  context: boolean;
  example?: Example;
  selected: string;
  solution: string;
}) {
  const { t } = useTranslation();
  const shownExample = example?.translation.trim()
    ? example
    : word.examples.find((item) => item.sentence.trim() && item.translation.trim());
  return (
    <details id="answer-explanation" className="group/explanation border-t border-border">
      <summary className="relative flex min-h-11 cursor-pointer list-none items-center justify-center px-7 text-sm font-semibold text-atlas-blue transition-colors hover:text-atlas-navy [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <BookOpen size={16} aria-hidden="true" />
          {t("game.answerExplanation")}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="absolute right-1 shrink-0 group-open/explanation:rotate-180"
        />
      </summary>
      <div className="space-y-2 border-t border-border px-3 py-2.5 sm:px-4">
        <p className="text-sm text-muted-foreground">
          {correct
            ? t(context ? "game.correctContext" : "game.correctMeaning")
            : t("game.feedbackHint")}
        </p>
        {!correct && (
          <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg bg-white/80 px-3 py-2 text-sm">
            <span className="text-slate-500">
              {t("game.yourAnswer")}{" "}
              <span className="font-medium text-red-700 line-through">{selected}</span>
            </span>
            <span className="text-slate-600">
              {t("game.correctAnswer")} <strong className="text-atlas-navy">{solution}</strong>
            </span>
          </div>
        )}
        <div>
          <p className="font-semibold text-atlas-navy">
            <SentenceWordTooltips text={word.word} focusWord={word} allowDuringGame />{" "}
            <span className="text-sm font-normal capitalize text-slate-500">
              · {formatWordType(word.partOfSpeech)}
            </span>
          </p>
          <p className="mt-1 font-semibold text-slate-800">{word.meanings.join(" · ")}</p>
          {word.usageNote && (
            <p className="mt-1 text-sm leading-normal text-slate-600">{word.usageNote}</p>
          )}
        </div>
        {word.attribution && <WordCredit credit={word.attribution} />}
        {shownExample && (
          <WordExample word={word} example={shownExample} compact allowDuringGame single />
        )}
        <PronunciationButtons
          word={word.word}
          uk={word.pronunciationUk}
          us={word.pronunciationUs}
        />
      </div>
    </details>
  );
}
