import type { WordEntry, WordInput } from "@yds-atlas/shared";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  aiSuggestionToWordInput,
  suggestWordsWithGemini,
} from "@/features/word-library/api/ai-word-api";
import type { WordFillProgress } from "@/features/word-library/model/prepare-word-inputs";
import { wordKey } from "@/features/word-library/model/word-normalization";
import { dailyGoal } from "@/shared/lib/daily-progress";
import { Alert, AlertDescription } from "@/shared/ui/alert";
import { Card, CardContent } from "@/shared/ui/card";
import { GuidedTour } from "@/shared/ui/guided-tour";
import { useSetupGuide } from "../hooks/use-setup-guide";
import { isGameReady } from "../model/game-engine";
import type { GameSession } from "../model/game-session";
import {
  alignChosenWords,
  type SetupSource,
  selectTaskWords,
  setupCandidates,
} from "../model/game-setup";
import { setupGuide } from "../model/tutorial-steps";
import { SetupIntro } from "./setup-intro";
import { SetupSourcePicker } from "./setup-source-picker";
import { SetupSummary } from "./setup-summary";
import { SetupTaskSettings } from "./setup-task-settings";

export function GameSetup({
  words,
  saved,
  modeSwitch,
  pauseMessage,
  listWords,
  onStart,
  onResume,
  discarding,
  onDiscard,
  onTutorial,
  onAddMany,
  onOpenLibrary,
}: {
  words: WordEntry[];
  saved: GameSession | null;
  modeSwitch?: ReactNode;
  pauseMessage: "setup.localPauseNotice" | "setup.accountPauseNotice";
  listWords: () => WordEntry[] | Promise<WordEntry[]>;
  onStart: (words: WordEntry[], batch: 5 | 10) => void | Promise<void>;
  onResume: () => void;
  discarding: boolean;
  onDiscard: () => void;
  onTutorial: () => void;
  onOpenLibrary: () => void;
  onAddMany: (
    words: WordInput[],
    onProgress?: (progress: WordFillProgress) => void,
  ) => Promise<{ added: number; duplicates: number }>;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<SetupSource>("starter");
  const [target, setTarget] = useState(dailyGoal);
  const [batch, setBatch] = useState<5 | 10>(5);
  const [ownKeys, setOwnKeys] = useState<string[]>([]);
  const [aiWords, setAiWords] = useState<WordInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<WordFillProgress | null>(null);
  const [error, setError] = useState("");
  const {
    guide,
    start: startGuide,
    finish,
    next,
    goTo,
  } = useSetupGuide({
    onReset: () => {
      setSource("starter");
      setBatch(5);
      setTarget(dailyGoal());
    },
    onSourceChange: setSource,
  });

  useEffect(() => {
    const begin = () => {
      // Consume the pending help request whether it arrived before mounting
      // or through the live event listener. Never replay it on later visits.
      sessionStorage.removeItem("atlas:game-setup-help");
      startGuide();
    };
    window.addEventListener("atlas:help-request", begin);
    if (sessionStorage.getItem("atlas:game-setup-help") === "1") begin();
    return () => window.removeEventListener("atlas:help-request", begin);
  }, [startGuide]);

  const ready = words.filter(isGameReady);
  const candidates = source === "ai" ? aiWords : setupCandidates(words, source, ownKeys);

  function changeSource(next: SetupSource) {
    setSource(next);
    setError("");
  }

  function changeBatch(next: 5 | 10) {
    setBatch(next);
    if (guide === 9 && next === 10) goTo(10);
  }

  async function importOwn(names: string[], onProgress?: (progress: WordFillProgress) => void) {
    if (guide !== null) {
      setSource("starter");
      goTo(8);
      return;
    }
    setBusy(true);
    try {
      const keys = names.map(wordKey);
      const readyKeys = new Set(
        (await listWords()).filter(isGameReady).map((word) => wordKey(word.word)),
      );
      const needsPreparation = names.filter((name) => !readyKeys.has(wordKey(name)));
      if (needsPreparation.length)
        await onAddMany(
          needsPreparation.map((word) => ({ word })),
          onProgress,
        );
      setOwnKeys(keys);
    } finally {
      setBusy(false);
    }
  }

  async function generateAiWords() {
    setBusy(true);
    setError("");
    try {
      const allKeys = new Set([
        ...words.map((word) => wordKey(word.word)),
        ...aiWords.map((word) => wordKey(word.word)),
      ]);
      const excluded = [...words, ...aiWords]
        .map((word) => word.word)
        .filter((word) => /^[a-z]+(?:[ '-][a-z]+)*$/i.test(word))
        .slice(-200);
      const result = await suggestWordsWithGemini(5, excluded);
      const generated = result.suggestions.map((suggestion) =>
        aiSuggestionToWordInput(suggestion, result.model),
      );
      if (generated.some((word) => allKeys.has(wordKey(word.word))))
        throw new Error(t("setup.noAiDuplicates"));
      setAiWords((current) => [...current, ...generated]);
    } catch (error) {
      setError(error instanceof Error ? error.message : t("setup.aiFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function start(short = false) {
    if (discarding || (saved && !saved.saved)) return;
    if (guide !== null) return;
    setBusy(true);
    setProgress(null);
    setError("");
    try {
      let currentWords = await listWords();
      const currentCandidates =
        source === "ai" ? aiWords : setupCandidates(currentWords, source, ownKeys);
      const selected = selectTaskWords(
        currentCandidates,
        target,
        short && currentCandidates.length < target,
        source === "starter",
      );
      if (!selected.length) throw new Error(t("setup.noReadyWords"));
      if (source === "ai") {
        await onAddMany(selected, setProgress);
        currentWords = await listWords();
      }
      const chosen = alignChosenWords(selected, currentWords);
      if (chosen.length !== selected.length) throw new Error(t("setup.incomplete"));
      await onStart(chosen, batch);
    } catch (error) {
      setError(error instanceof Error ? error.message : t("setup.startFailed"));
    } finally {
      setProgress(null);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <SetupIntro
        saved={saved}
        guideActive={guide !== null}
        onStartGuide={startGuide}
        onTutorial={onTutorial}
        onResume={onResume}
        discarding={discarding}
        starting={busy}
        onDiscard={onDiscard}
        modeSwitch={modeSwitch}
      />
      <div
        id="task-setup-panels"
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.48fr)]"
      >
        <Card id="task-configuration" className="min-w-0">
          <CardContent className="flex flex-col gap-5 p-4 sm:p-6">
            <SetupSourcePicker
              source={source}
              onSourceChange={changeSource}
              ready={ready}
              candidates={candidates}
              ownKeys={ownKeys}
              busy={busy || discarding}
              guideActive={guide !== null}
              onOpenLibrary={onOpenLibrary}
              onReviewed={() => {
                if (guide === 5) goTo(6);
              }}
              onCorrected={() => {
                if (guide === 6) goTo(7);
              }}
              onImport={importOwn}
              aiWords={aiWords}
              onGenerateAi={() => void generateAiWords()}
            />
            <SetupTaskSettings
              target={target}
              onTargetChange={setTarget}
              batch={batch}
              onBatchChange={changeBatch}
            />
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
        <SetupSummary
          target={target}
          candidateCount={candidates.length}
          batch={batch}
          busy={busy || discarding}
          progress={progress}
          saved={saved}
          pauseMessage={pauseMessage}
          onStart={(short) => void start(short)}
        />
      </div>
      {guide !== null && (
        <GuidedTour
          step={setupGuide[guide]}
          index={guide}
          total={setupGuide.length}
          name="Hazırlık rehberi"
          onNext={next}
          onExit={finish}
        />
      )}
    </div>
  );
}
