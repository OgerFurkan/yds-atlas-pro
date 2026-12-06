import type { OnlineLesson } from "@yds-atlas/shared";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FlashcardBack, FlashcardFront } from "@/features/learning-game/components/flashcard-faces";
import { useCardFlip } from "@/features/learning-game/hooks/use-card-flip";
import { ATLAS_TIER_ORDER, hasAtlasTiers } from "@/features/word-library/model/tiered-examples";
import { withOccurrenceKeys } from "@/shared/lib/occurrence-keys";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { PronunciationButtons } from "@/shared/ui/pronunciation-buttons";
import { WordCredit } from "@/shared/ui/word-credit";
import { WordExample } from "@/shared/vocabulary/word-example";

interface FlashcardPanelProps {
  word: OnlineLesson;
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
  const example = word.examples[0];

  return (
    <div className="lesson-flashcard mx-auto w-full min-w-0 space-y-4">
      <button
        id="atlas-card-flip"
        type="button"
        aria-label={back ? t("game.cardBack") : t("game.reveal")}
        aria-describedby={back ? "word-information" : undefined}
        aria-pressed={back}
        aria-disabled={turning}
        onClick={flip}
        className="group mx-auto block w-full max-w-[26rem] cursor-pointer rounded-3xl text-left outline-offset-4 focus-visible:outline-2 focus-visible:outline-atlas-orange aria-disabled:cursor-wait"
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
          className="ml-auto min-w-0 whitespace-normal"
          disabled={busy || !revealed || turning}
          onClick={onNext}
        >
          {t("game.nextWord")} <ArrowRight size={18} />
        </Button>
      </div>

      {revealed && (
        <div className="space-y-2 wrap-break-word">
          {word.usageNote && (
            <div className="rounded-lg border border-border p-2.5 text-sm">
              <p className="font-semibold text-atlas-navy">{t("game.usageNote")}</p>
              <p className="text-muted-foreground">{word.usageNote}</p>
            </div>
          )}
          {example && (
            <div
              id="word-example"
              className="w-full min-w-0 rounded-lg border border-border p-2.5 wrap-break-word *:max-w-none"
            >
              <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500">
                {t("game.context")}
              </p>
              <WordExample word={word} example={example} compact allowDuringGame />
            </div>
          )}
          {word.attribution && <WordCredit credit={word.attribution} />}
          {hasAtlasTiers(word.examples) && (
            <details className="rounded-xl border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer text-sm font-semibold text-atlas-navy">
                Tüm 5 seviyeli cümleyi gör
              </summary>
              <ol className="mt-3 space-y-4">
                {withOccurrenceKeys(word.examples.slice(0, 5), (example) => example.sentence).map(
                  ({ item, key }, index) => (
                    <li key={key} className="border-t pt-3">
                      <span className="mb-1 block text-xs font-semibold uppercase text-atlas-blue">
                        {ATLAS_TIER_ORDER[index]}
                      </span>
                      <WordExample word={word} example={item} compact allowDuringGame />
                    </li>
                  ),
                )}
              </ol>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
