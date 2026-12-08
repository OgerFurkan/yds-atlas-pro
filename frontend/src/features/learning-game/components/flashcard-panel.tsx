import type { OnlineLesson } from "@yds-atlas/shared";
import { usableExamples } from "@yds-atlas/shared/game-engine";
import { ArrowRight, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FlashcardBack, FlashcardFront } from "@/features/learning-game/components/flashcard-faces";
import { useCardFlip } from "@/features/learning-game/hooks/use-card-flip";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { PronunciationButtons } from "@/shared/ui/pronunciation-buttons";
import { WordCredit } from "@/shared/ui/word-credit";
import { WordExample } from "@/shared/vocabulary/word-example";
import "./flashcard.css";

interface FlashcardPanelProps {
  word: OnlineLesson & { alternatives?: string[] };
  busy?: boolean;
  onNext: () => void;
  onFlip?: (back: boolean) => void;
  onPronounce?: () => void;
}

// Remounting per word resets the flip state without an effect (and without a reverse animation).
export function FlashcardPanel(props: FlashcardPanelProps) {
  return <FlashcardCard key={props.word.word} {...props} />;
}

function FlashcardCard({ word, busy, onNext, onFlip, onPronounce }: FlashcardPanelProps) {
  const { t } = useTranslation();
  const { back, revealed, turning, flip, finishTurn } = useCardFlip({ onFlip });
  const examples = word.alternatives
    ? usableExamples({ word: word.word, alternatives: word.alternatives, examples: word.examples })
    : word.examples;
  const example = examples.find((item) => item.sentence.trim() && item.translation.trim());
  const note = word.usageNote?.trim();

  return (
    <div className="lesson-flashcard w-full min-w-0">
      <button
        id="atlas-card-flip"
        type="button"
        aria-label={back ? t("game.cardBack") : t("game.reveal")}
        aria-describedby={back ? "word-information" : undefined}
        aria-pressed={back}
        aria-disabled={turning}
        onClick={flip}
        className="group block w-full cursor-pointer rounded-3xl text-left outline-offset-4 focus-visible:outline-2 focus-visible:outline-atlas-orange aria-disabled:cursor-wait"
        style={{ perspective: "50rem", WebkitPerspective: "50rem" }}
      >
        <span
          data-testid="atlas-card-faces"
          data-side={back ? "back" : "front"}
          className={cn(
            "relative grid w-full rounded-3xl transform-3d",
            "transition-transform duration-500 ease-[cubic-bezier(.22,.61,.36,1)] motion-reduce:transition-none",
            back && "transform-[rotateY(180deg)]",
          )}
          style={{
            WebkitTransformStyle: "preserve-3d",
          }}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === "transform") {
              finishTurn();
            }
          }}
        >
          <FlashcardFront word={word} hidden={back} />
          <FlashcardBack word={word} hidden={!back} />
        </span>
      </button>

      <div className="lesson-flash-actions flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1">
        {revealed && (
          <PronunciationButtons
            word={word.word}
            uk={word.pronunciationUk}
            us={word.pronunciationUs}
            onComplete={onPronounce}
          />
        )}
        <Button
          id="flashcard-next"
          aria-label={t("game.nextWord")}
          className="ml-auto min-w-0 whitespace-normal"
          disabled={busy || !revealed || turning}
          onClick={onNext}
        >
          <span className="lesson-next-full">{t("game.nextWord")}</span>
          <span className="lesson-next-short">{t("game.nextWordShort")}</span>
          <ArrowRight size={18} />
        </Button>
      </div>

      {revealed && (note || example || word.attribution) && (
        <details className="lesson-flash-details group rounded-xl border border-border bg-card px-3">
          <summary className="cursor-pointer list-none justify-between gap-2 text-sm font-semibold text-atlas-blue [&::-webkit-details-marker]:hidden">
            {t("game.wordUsage")}
            <ChevronDown aria-hidden="true" size={16} className="group-open:rotate-180" />
          </summary>
          <div className="space-y-2 border-t border-border py-3">
            {note && <p className="wrap-break-word text-sm text-muted-foreground">{note}</p>}
            {example && (
              <div id="word-example">
                <WordExample word={word} example={example} compact allowDuringGame single />
              </div>
            )}
            {word.attribution && <WordCredit credit={word.attribution} />}
          </div>
        </details>
      )}
    </div>
  );
}
