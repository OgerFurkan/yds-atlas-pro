import { Square, Volume2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePronunciation } from "@/shared/hooks/use-pronunciation";
import { Button } from "@/shared/ui/button";

export function PronunciationButtons({
  word,
  uk,
  us,
  onComplete,
  compact = false,
}: {
  word: string;
  uk?: string;
  us?: string;
  compact?: boolean;
  onComplete?: () => void;
}) {
  const { t } = useTranslation();
  const speech = usePronunciation(word, uk, us);
  const state = speech.state;
  const current = speech.pending ?? speech.active;
  return (
    <div id={compact ? undefined : "word-pronunciation"} className="space-y-2">
      <div className={compact ? "my-2 flex gap-2" : "flex flex-wrap justify-center gap-2"}>
        {(["UK", "US"] as const).map((accent) => (
          <Button
            key={accent}
            id={compact ? undefined : `pronunciation-${accent.toLowerCase()}`}
            variant="outline"
            size="sm"
            aria-label={t(
              current === accent ? "discovery.audio.stopChoice" : "discovery.audio.playChoice",
              { accent },
            )}
            aria-pressed={speech.active === accent}
            onClick={async () => {
              const result = await speech.play(accent);
              if (result === "ended") onComplete?.();
            }}
            className={compact ? "atlas-tooltip-audio" : "text-blue"}
          >
            {current === accent ? (
              <Square size={14} />
            ) : (
              <Volume2 size={16} className="text-atlas-orange" />
            )}{" "}
            {compact ? (accent === "UK" ? "British" : "American") : accent}
            {!compact && (
              <span className="text-xs font-normal">
                {t(
                  speech.pending === accent
                    ? "discovery.speechWait"
                    : current === accent
                      ? "discovery.stopListening"
                      : "discovery.listen",
                )}
              </span>
            )}
          </Button>
        ))}
      </div>
      {state.status === "error" ? (
        <p role="status" className="text-center text-xs text-destructive">
          {t(`discovery.audio.${state.reason}`, { accent: state.accent })}
          {onComplete && (
            <Button
              id="pronunciation-recovery"
              className="relative"
              variant="link"
              size="sm"
              onClick={onComplete}
            >
              {t("discovery.audio.skip")}
            </Button>
          )}
        </p>
      ) : (
        <p role="status" className="sr-only">
          {t(`discovery.audio.${state.status}`)}
        </p>
      )}
    </div>
  );
}
