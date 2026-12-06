import type { DiscoveryPublic, DiscoveryReceipt } from "@yds-atlas/shared";
import { CircleCheck, CircleMinus, List, MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import {
  type DailyQuestion,
  persistDiscoveryChoice,
  questionLetters,
  questionLibraryInput,
  readDiscoveryChoice,
} from "../model/daily-discovery";
import {
  AddToLibrary,
  DiscoveryCard,
  type DiscoveryLibrary,
  discoveryInspectorAction,
  Listen,
  SaveSpace,
} from "./daily-discovery-card";
import { AnswerConfetti } from "./daily-discovery-confetti";

export function DailyExam({
  item,
  day,
  library,
  answer,
}: {
  item: DailyQuestion | DiscoveryPublic["question"];
  day: string;
  library: DiscoveryLibrary;
  answer?: (choice: number | null, signal?: AbortSignal) => Promise<DiscoveryReceipt | null>;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage === "en" ? "en" : "tr";
  const local = "correct" in item ? item : null;
  const [receipt, setReceipt] = useState<DiscoveryReceipt | null>(null);
  const [localChoice, setLocalChoice] = useState(() =>
    !library.owner ? readDiscoveryChoice(null, day, item.id) : null,
  );
  const [pending, setPending] = useState(Boolean(answer));
  const [answerError, setAnswerError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const transfer = useRef<AbortController | null>(null);
  const answerRequest = useRef(answer);
  useEffect(() => {
    answerRequest.current = answer;
  }, [answer]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh retries the checked receipt read.
  useEffect(() => {
    const read = answerRequest.current;
    if (!read) return;
    const controller = new AbortController();
    const saved = library.owner ? null : readDiscoveryChoice(null, day, item.id);
    void read(saved, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setReceipt(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswerError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => {
      controller.abort();
      transfer.current?.abort();
    };
  }, [day, item.id, library.owner, refresh]);

  const full = receipt?.question ?? local;
  const chosen = receipt?.choice ?? (local ? localChoice : null);
  const picked = chosen === null ? undefined : full?.choices[chosen];
  const correct = full?.choices[full.correct];
  const hintTerm = item.choices.reduce(
    (longest, option) => (option.term.length > longest.length ? option.term : longest),
    "",
  );
  const succeeded = chosen === full?.correct;
  const [left, right] = item.prompt.split("_____");
  const reveal = useRef<HTMLElement>(null);
  const focusReveal = useRef(false);
  const [celebrate, setCelebrate] = useState(false);
  const [reviewingChoices, setReviewingChoices] = useState(false);

  useEffect(() => {
    if (chosen === null || !focusReveal.current) return;
    focusReveal.current = false;
    reveal.current?.focus({ preventScroll: true });
  }, [chosen]);

  useEffect(() => {
    if (!celebrate) return;
    const cleanup = window.setTimeout(() => setCelebrate(false), 2250);
    return () => window.clearTimeout(cleanup);
  }, [celebrate]);

  async function choose(value: number) {
    if (chosen !== null || pending || transfer.current) return;
    setAnswerError(false);
    if (answer) {
      const controller = new AbortController();
      transfer.current = controller;
      setPending(true);
      try {
        const outcome = await answer(value, controller.signal);
        if (!outcome || controller.signal.aborted) return;
        if (!library.owner) {
          try {
            persistDiscoveryChoice(null, day, item.id, outcome.choice);
          } catch {
            /* Storage may be blocked. */
          }
        }
        focusReveal.current = true;
        setCelebrate(
          (outcome.new || !library.owner) && outcome.choice === outcome.question.correct,
        );
        setReceipt(outcome);
      } catch {
        if (!controller.signal.aborted) setAnswerError(true);
      } finally {
        transfer.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
      return;
    }
    if (!local || library.owner) return;
    const selected = readDiscoveryChoice(null, day, item.id) ?? value;
    try {
      persistDiscoveryChoice(null, day, item.id, selected);
    } catch {
      /* Storage may be blocked. */
    }
    focusReveal.current = true;
    setCelebrate(selected === local.correct);
    setLocalChoice(selected);
  }

  return (
    <DiscoveryCard
      tone="exam"
      heading={t("discovery.questionTitle")}
      intro={
        <>
          <p className="atlas-discovery-card__instruction">{t("discovery.instructions")}</p>
          <div className="atlas-discovery-card__stack">
            <p
              className="atlas-discovery-card__prompt atlas-discovery-card__reserve"
              aria-hidden="true"
              lang="en"
            >
              {left}
              <mark className="atlas-discovery-card__answer">{correct?.term ?? hintTerm}</mark>
              {right}
            </p>
            <p
              className="atlas-discovery-card__prompt atlas-discovery-card__reserve"
              aria-hidden="true"
              lang="en"
            >
              {left}
              <span className="atlas-discovery-card__blank">_____</span>
              {right}
            </p>
            <p className="atlas-discovery-card__prompt" data-visible-prompt lang="en">
              {!picked || !correct ? (
                <>
                  {left}
                  <span className="atlas-discovery-card__blank">_____</span>
                  {right}
                </>
              ) : (
                <SentenceWordTooltips
                  text={left + correct.term + right}
                  highlight={{
                    start: left.length,
                    end: left.length + correct.term.length,
                    className: "atlas-discovery-card__answer",
                    ref: reveal,
                  }}
                  renderAction={(entry) => discoveryInspectorAction(entry, library)}
                />
              )}
            </p>
          </div>
        </>
      }
    >
      <fieldset className="atlas-discovery-card__options" data-reviewing={reviewingChoices}>
        <legend className="sr-only">{t("discovery.choices")}</legend>
        {item.choices.map((option, index) => {
          const choiceState =
            chosen === null
              ? undefined
              : index === full?.correct
                ? "correct"
                : index === chosen
                  ? "incorrect"
                  : undefined;
          return (
            <button
              key={option.term}
              type="button"
              className="atlas-discovery-card__option"
              data-state={choiceState}
              aria-disabled={chosen !== null || pending}
              onClick={() => void choose(index)}
            >
              <span className="atlas-discovery-card__letter">{questionLetters[index]}</span>
              <span lang="en">{option.term}</span>
              {choiceState && (
                <>
                  {choiceState === "correct" ? (
                    <CircleCheck size={16} aria-hidden="true" />
                  ) : (
                    <CircleMinus size={16} aria-hidden="true" />
                  )}
                  <span className="sr-only">
                    {t(
                      choiceState === "correct"
                        ? "discovery.correctOption"
                        : "discovery.yourChoice",
                    )}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </fieldset>
      <div className="atlas-discovery-card__result">
        <div
          className="atlas-discovery-card__stack atlas-discovery-card__feedback"
          data-answered={picked !== undefined}
        >
          {correct &&
            full?.choices
              .filter((option) => option !== correct)
              .map((option) => (
                <div
                  key={option.term}
                  className="atlas-discovery-card__solution atlas-discovery-card__reserve"
                  aria-hidden="true"
                >
                  <div className="atlas-discovery-card__solution-summary">
                    <p className="atlas-discovery-card__verdict">
                      <CircleMinus size={16} />
                      {t("discovery.incorrect")}
                    </p>
                    <p>
                      <strong>{correct.term}</strong> · {correct.tr}
                    </p>
                  </div>
                  <p>{full?.reason[lang]}</p>
                  <p>{t("discovery.distractor", { term: option.term, meaning: option.tr })}</p>
                </div>
              ))}
          <div aria-live="polite" aria-atomic="true">
            {picked && correct ? (
              <div className="atlas-discovery-card__solution" data-correct={succeeded}>
                <div className="atlas-discovery-card__solution-summary">
                  <p className="atlas-discovery-card__verdict">
                    {succeeded ? (
                      <CircleCheck size={16} aria-hidden="true" />
                    ) : (
                      <CircleMinus size={16} aria-hidden="true" />
                    )}
                    {t(succeeded ? "discovery.correct" : "discovery.incorrect")}
                  </p>
                  <p>
                    <strong lang="en">{correct.term}</strong> <span aria-hidden="true">·</span>{" "}
                    <span lang="tr">{correct.tr}</span>
                  </p>
                </div>
                <p>{full?.reason[lang]}</p>
                {!succeeded && (
                  <p>{t("discovery.distractor", { term: picked.term, meaning: picked.tr })}</p>
                )}
              </div>
            ) : (
              <p className="atlas-discovery-card__feedback-hint">{t("discovery.waitForAnswer")}</p>
            )}
          </div>
        </div>
      </div>
      {answerError && (
        <div role="alert">
          {t("discovery.answerUnavailable")}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAnswerError(false);
              setPending(true);
              setRefresh((current) => current + 1);
            }}
          >
            {t("dashboard.retry")}
          </Button>
        </div>
      )}
      <div className="atlas-discovery-card__stack atlas-discovery-card__footer">
        <SaveSpace library={library} />
        <div className="atlas-discovery-card__actions">
          {picked && full && correct && (
            <>
              <AddToLibrary input={questionLibraryInput(full)} library={library} />
              <Listen term={correct.term} />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="atlas-discovery-card__review-toggle"
                aria-label={t(
                  reviewingChoices ? "discovery.showSolution" : "discovery.reviewChoices",
                )}
                aria-pressed={reviewingChoices}
                title={t(reviewingChoices ? "discovery.showSolution" : "discovery.reviewChoices")}
                onClick={() => setReviewingChoices((value) => !value)}
              >
                {reviewingChoices ? <MessageSquareText size={17} /> : <List size={17} />}
              </Button>
            </>
          )}
        </div>
      </div>
      {celebrate && <AnswerConfetti />}
    </DiscoveryCard>
  );
}
