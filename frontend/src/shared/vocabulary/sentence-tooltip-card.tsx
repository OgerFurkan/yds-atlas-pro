import type { LexiconPreview } from "@yds-atlas/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PronunciationButtons } from "@/shared/ui/pronunciation-buttons";
import type { OpenTurkishDictionary } from "./open-turkish-dictionary";
import type { TooltipVocabulary } from "./sentence-tooltip";

export function SentenceTooltipCard({
  text,
  token,
  selected,
  action,
  personal,
  known,
  fallback,
  renderDefinitionAction,
  matches,
  lookup,
  owner,
  status,
  onClose,
  onRetry,
}: {
  text: string;
  token: string;
  selected?: LexiconPreview;
  action?: ReactNode;
  personal?: TooltipVocabulary;
  known?: TooltipVocabulary;
  fallback?: OpenTurkishDictionary;
  renderDefinitionAction?: (
    definition: Pick<LexiconPreview, "word" | "meanings" | "partOfSpeech" | "attribution">,
  ) => ReactNode;
  matches: LexiconPreview[];
  lookup: boolean;
  owner: string | null;
  status: string;
  onClose: () => void;
  onRetry: () => void;
}) {
  const { t, i18n } = useTranslation();
  const word = fallback && fallback.entries.length ? fallback.word : (known?.word ?? token);
  return (
    <span lang={!owner && !personal ? i18n.resolvedLanguage : "tr"} className="block">
      <span className="flex items-center justify-between gap-4">
        <strong lang="en" className="atlas-tooltip-title">
          {word !== token ? word : text}
        </strong>
        <button
          aria-label={t("sentenceLookup.close")}
          type="button"
          className="atlas-tooltip-close"
          onClick={() => onClose()}
        >
          ×
        </button>
      </span>
      {personal?.meanings.length ? (
        <>
          <span className="block text-xs text-muted-foreground">{personal.partOfSpeech}</span>
          <PronunciationButtons
            compact
            word={token}
            uk={
              personal.word.toLowerCase() === token
                ? (personal.pronunciationUk ?? undefined)
                : undefined
            }
            us={
              personal.word.toLowerCase() === token
                ? (personal.pronunciationUs ?? undefined)
                : undefined
            }
          />
          <strong className="block text-base leading-snug">{personal.meanings[0]}</strong>
          {personal.meanings.length > 1 && (
            <span className="mt-1 block text-xs text-muted-foreground">
              {personal.meanings.slice(1).join(" · ")}
            </span>
          )}
        </>
      ) : fallback?.entries.length ? (
        <>
          {fallback.entries.map((entry) => (
            <span className="mt-2 block" key={entry.partOfSpeech}>
              <span className="block text-xs text-muted-foreground">{entry.partOfSpeech}</span>
              <strong className="block text-sm">{entry.meanings.join(" · ")}</strong>
              {fallback.source &&
                renderDefinitionAction?.({
                  ...entry,
                  word: fallback.word,
                  attribution: {
                    source: fallback.source.url,
                    license: fallback.source.license,
                    author: fallback.source.provider,
                  },
                })}
            </span>
          ))}
          {fallback.source && (
            <span className="mt-1 block text-xs">
              <a href={fallback.source.url} target="_blank" rel="noreferrer">
                {fallback.source.provider}
              </a>
              {" · "}
              <a href={fallback.source.licenseUrl} target="_blank" rel="noreferrer">
                {fallback.source.license}
              </a>
            </span>
          )}
        </>
      ) : selected ? (
        <>
          <span className="block text-xs text-atlas-muted">
            {selected.partOfSpeech}
            {selected.word === token && selected.ipaUk && " · UK " + selected.ipaUk}
            {selected.word === token &&
              selected.ipaUs &&
              selected.ipaUs !== selected.ipaUk &&
              " · US " + selected.ipaUs}
          </span>
          <PronunciationButtons
            compact
            word={token}
            uk={selected.word === token ? (selected.audioUk ?? undefined) : undefined}
            us={selected.word === token ? (selected.audioUs ?? undefined) : undefined}
          />
          <strong className="block text-base leading-snug">{selected.meanings[0]}</strong>
          {selected.word !== token && (
            <span className="mt-1 block text-xs text-atlas-muted">
              Kök biçimi · {selected.word}
            </span>
          )}
          {selected.attribution && (
            <span className="block text-xs">
              <a href={selected.attribution.source} rel="noreferrer" target="_blank">
                {selected.attribution.author}
              </a>{" "}
              ·{" "}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                rel="noreferrer"
                target="_blank"
              >
                CC BY-SA 4.0
              </a>
            </span>
          )}
          {action && <span className="mt-2 block">{action}</span>}
          {selected.meanings.length > 1 && (
            <details className="mt-3 border-t border-border pt-2 text-xs">
              <summary className="cursor-pointer font-semibold">Daha fazla bilgi</summary>
              {selected.meanings.slice(1).join(" · ")}
            </details>
          )}
        </>
      ) : matches.length > 1 ? (
        <>
          <span>Bağlama göre birden fazla anlam mümkün.</span>
          {matches.map((m) => (
            <span className="block" key={m.id}>
              {m.word} · {m.partOfSpeech} · {m.meanings[0]}
            </span>
          ))}
        </>
      ) : known?.meanings.length ? (
        <>
          <span className="block text-xs text-muted-foreground">{known.partOfSpeech}</span>
          <strong className="block text-base">{known.meanings.join(" · ")}</strong>
          <span className="block text-xs text-muted-foreground">
            {t("sentenceLookup.editorial")}
          </span>
          {renderDefinitionAction?.({ ...known, attribution: null })}
        </>
      ) : !lookup ? (
        <span>{owner ? t("sentenceLookup.paused") : t("sentenceLookup.guest")}</span>
      ) : status === "denied" || status === "unavailable" ? (
        <span>
          {t(status === "denied" ? "sentenceLookup.denied" : "sentenceLookup.unavailable")}
        </span>
      ) : status === "error" ? (
        <button type="button" onClick={onRetry}>
          {t("sentenceLookup.retry")}
        </button>
      ) : status !== "ready" ? (
        <span>{t("sentenceLookup.searching")}</span>
      ) : (
        <span>{t("sentenceLookup.missing")}</span>
      )}
    </span>
  );
}
