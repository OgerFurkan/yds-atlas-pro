import type { WordEntry } from "@yds-atlas/shared";
import { FlipHorizontal2 } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { formatWordType } from "@/features/word-library/model/word-normalization";
import { cn } from "@/shared/lib/utils";

type FlashcardWord = Pick<WordEntry, "word" | "meanings" | "partOfSpeech" | "cefr">;

const hiddenBackface: CSSProperties = {
  backfaceVisibility: "hidden",
  WebkitBackfaceVisibility: "hidden",
};

export function FlashcardFace({
  word,
  side,
  hidden,
}: {
  word: FlashcardWord;
  side: "front" | "back";
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const back = side === "back";
  const cefr = word.cefr && word.cefr !== "Belirtilmedi" ? word.cefr : undefined;

  return (
    <span
      id={back ? "word-information" : undefined}
      aria-hidden={hidden}
      className={cn("lesson-card-face", back ? "atlas-card-back" : "atlas-card-front")}
      style={{ ...hiddenBackface, transform: back ? "rotateY(180deg)" : undefined }}
    >
      <span className="lesson-card-term font-display">{word.word}</span>
      {back && (
        <>
          <span className="lesson-card-meta">
            <span>{formatWordType(word.partOfSpeech) || t("game.undefinedType")}</span>
            {cefr && <span>{cefr}</span>}
          </span>
          <span className="lesson-card-definition">
            <span>{t("game.turkishMeaning")}</span>
            <strong>{word.meanings.join(" \u00b7 ") || t("game.meaningMissing")}</strong>
          </span>
        </>
      )}
      <span className="lesson-card-turn">
        <FlipHorizontal2 aria-hidden="true" size={16} />
        {back ? t("game.flipBack") : t("game.flip")}
      </span>
    </span>
  );
}
