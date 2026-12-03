import type { WordGroup } from "@yds-atlas/shared";
import { lazy, type ReactNode, Suspense, useCallback, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ToastContainer } from "react-toastify";
import { LearningGamePage } from "@/features/learning-game/components/learning-game-page";
import { useOnlineAssessment } from "@/features/learning-game/hooks/use-online-assessment";
import "react-toastify/dist/ReactToastify.css";

import { AppFooter } from "@/app/components/app-footer";
import { AppHeader } from "@/app/components/app-header";
import { AtlasToastClose, AtlasToastIcon } from "@/app/components/atlas-toast-controls";
import { useHashScreen } from "@/app/hooks/use-hash-screen";
import { useNotify } from "@/app/hooks/use-notify";
import type { createAccountApi } from "@/features/account/api/account-api";
import { useAccountData } from "@/features/account/hooks/use-account-data";
import type { AccountBootstrap } from "@/features/account/model/account-cache";
import { AiChatWidget } from "@/features/ai-chat/components/ai-chat-widget";
import { AccountDialog } from "@/features/auth/components/account-dialog";
import type { useAuth } from "@/features/auth/hooks/use-auth";
import { DashboardPage } from "@/features/dashboard/components/dashboard-page";
import type { useDashboardSummary } from "@/features/dashboard/hooks/use-dashboard-summary";
import { useGoalCelebration } from "@/features/dashboard/hooks/use-goal-celebration";
import {
  hasActiveLocalGame,
  hasCoachLocalGame,
  readSession,
  subscribeGameChanges,
} from "@/features/learning-game/task-storage";
import { INSPECTOR_UI_ENABLED } from "@/features/word-inspector/api/word-inspector-api";
import type { LibraryView } from "@/features/word-library/components/library-view-tabs";
import type { DailyGroup, DailyGroupPreset } from "@/features/word-library/model/daily-groups";
import { wordLibraryActions } from "@/features/word-library/model/word-library-actions";
import { PreferencesDialog } from "@/shared/ui/preferences-dialog";
import { SentenceVocabularyProvider } from "@/shared/vocabulary/sentence-vocabulary-provider";

const WordInspectorPage = lazy(() =>
  import("@/features/word-inspector/components/word-inspector-page").then((module) => ({
    default: module.WordInspectorPage,
  })),
);

const WordLibraryPage = lazy(() =>
  import("@/features/word-library/components/word-library-page").then((module) => ({
    default: module.WordLibraryPage,
  })),
);

export function AppWorkspace({
  auth,
  api,
  initial,
  draftNotice,
  onLogin,
  now,
  dashboard,
  onRefreshDashboard,
}: {
  auth: ReturnType<typeof useAuth>;
  api: ReturnType<typeof createAccountApi> | null;
  initial: AccountBootstrap | null;
  draftNotice: ReactNode;
  onLogin: () => void;
  now: Date;
  dashboard: ReturnType<typeof useDashboardSummary>;
  onRefreshDashboard: () => void;
}) {
  const { t } = useTranslation();
  const notify = useNotify();
  const account = useAccountData(auth.user?.id, api, initial, notify);
  const library = account.library;
  const { applyScores: applyLearningScores } = library;
  const { refreshProgress: refreshAccountProgress, complete } = account;
  const { celebrationDay, clearCelebration, observeCompletion } = useGoalCelebration();
  const applyScores = useCallback(
    (session: Parameters<typeof applyLearningScores>[0]) =>
      observeCompletion(() => applyLearningScores(session)),
    [observeCompletion, applyLearningScores],
  );
  const refreshProgress = useCallback(
    () => observeCompletion(refreshAccountProgress),
    [observeCompletion, refreshAccountProgress],
  );
  const completeSession = useCallback(
    (session: Parameters<NonNullable<typeof complete>>[0]) =>
      observeCompletion(() => {
        if (!complete) throw new Error("Session completion requires an account.");
        return complete(session);
      }),
    [complete, observeCompletion],
  );
  const activeLocalGame = useSyncExternalStore(subscribeGameChanges, hasActiveLocalGame);
  const draftBlocked = !!initial?.sessionConflict;
  const inspectorBlocked = activeLocalGame || draftBlocked;
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { screen, navigate } = useHashScreen();
  const [coachOpen, setCoachOpen] = useState(false);
  const [discardOnEntry, setDiscardOnEntry] = useState(false);
  const onlineOwner = initial?.onlineProtocol === 1 ? auth.user?.id : undefined;
  const online = useOnlineAssessment(onlineOwner, coachOpen || screen === "game");
  const coachSession = useSyncExternalStore(subscribeGameChanges, hasCoachLocalGame);
  const coachBlocked = draftBlocked || coachSession || online.view?.status === "active";
  const [libraryView, setLibraryView] = useState<LibraryView>(() =>
    sessionStorage.getItem("atlas:daily-plan-help") === "1" ? "plan" : "words",
  );
  const [initialGroup, setInitialGroup] = useState<WordGroup | "all">("all");
  const [gamePreset, setGamePreset] = useState<DailyGroupPreset | null>(null);
  const clearGamePreset = useCallback(() => setGamePreset(null), []);

  function navigateLibrary(group: WordGroup | "all" = "all") {
    setInitialGroup(group);
    setLibraryView("words");
    setGamePreset(null);
    navigate("library");
  }

  function openLibraryPlan() {
    setGamePreset(null);
    setLibraryView("plan");
    navigate("library");
  }

  function studyDailyGroup(group: DailyGroup) {
    if (hasActiveLocalGame()) {
      notify.info(t("taskIntro.chooseSavedTask"));
      if (!readSession()) {
        return;
      }
    }
    setGamePreset({
      day: group.day,
      wordIds: group.playableWords.map((word) => word.id),
    });
    navigate("game");
  }

  const { saveWord, saveWordProtected, addWords } = wordLibraryActions(
    library,
    auth.user?.id,
    inspectorBlocked,
  );

  return (
    <SentenceVocabularyProvider
      userId={auth.user?.id}
      enabled={screen !== "game" && !inspectorBlocked}
      allowPoolLookup={!!auth.user && screen !== "game" && !inspectorBlocked}
    >
      <div
        className={`flex min-h-dvh flex-col bg-atlas-canvas ${screen === "home" ? "focused-home-shell" : ""}`}
      >
        <AppHeader
          onOpenAccount={() => (auth.user ? setAccountOpen(true) : onLogin())}
          onOpenSettings={() => setSettingsOpen(true)}
          signedIn={!!auth.user}
          accountInitial={auth.user?.email?.[0]?.toUpperCase() || "A"}
          showInspector={
            !!auth.user && INSPECTOR_UI_ENABLED && screen !== "game" && !inspectorBlocked
          }
          screen={screen}
          planActive={screen === "library" && libraryView === "plan"}
          onOpenPlan={openLibraryPlan}
          onNavigate={(nextScreen) => {
            if (nextScreen === "library") {
              setInitialGroup("all");
              setLibraryView(
                sessionStorage.getItem("atlas:daily-plan-help") === "1" ? "plan" : "words",
              );
            }
            setGamePreset(null);
            navigate(nextScreen);
          }}
        />
        <main
          className={
            screen === "home"
              ? "mx-auto atlas-shell-width w-full min-w-0 flex-1 px-4 pt-3 pb-8 sm:px-7 sm:pt-6 lg:px-10"
              : "mx-auto atlas-shell-width w-full min-w-0 flex-1 px-4 py-6 sm:px-7 sm:py-9 lg:px-10"
          }
        >
          {draftNotice}
          {auth.error && (
            <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {auth.error}
            </p>
          )}
          {library.loadError && screen !== "library" && (
            <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {library.loadError}{" "}
              <button
                type="button"
                className="cursor-pointer underline"
                onClick={() => void library.reload()}
              >
                Yeniden dene
              </button>
            </div>
          )}
          {screen === "home" ? (
            <DashboardPage
              now={now}
              dashboard={dashboard}
              onRefreshDashboard={onRefreshDashboard}
              words={library.words}
              libraryReady={!library.loading && !library.loadError}
              celebrationDay={celebrationDay}
              onCelebrated={clearCelebration}
              onGoalChange={(goal, previous) =>
                account.saveGoal(goal, previous).then((saved) => {
                  if (saved) notify.info(t("dashboard.goalSaved", { goal }));
                  return saved;
                })
              }
              discovery={{
                owner: auth.user?.id ?? null,
                save: async (word) => {
                  const result = await library.addMany([word]);
                  onRefreshDashboard();
                  return result;
                },
                onLogin,
              }}
              onOpenLibrary={navigateLibrary}
              onOpenPlan={openLibraryPlan}
              onStartLearning={() => navigate("game")}
            />
          ) : screen === "inspector" ? (
            !auth.user || !INSPECTOR_UI_ENABLED ? (
              <p role="alert">Word Inspector şu an erişime açık değil.</p>
            ) : inspectorBlocked ? (
              <div role="alert" className="rounded-xl border bg-white p-6">
                Devam eden oyunun sırasında Word Inspector kapalı. İlerlemen korunuyor.
                <button type="button" className="ml-4 underline" onClick={() => navigate("game")}>
                  Oyuna dön
                </button>
              </div>
            ) : (
              <Suspense fallback={<p role="status">Kelime inceleme açılıyor…</p>}>
                <WordInspectorPage
                  userId={auth.user.id}
                  onAddToLibrary={(word) => library.addMany([word])}
                />
              </Suspense>
            )
          ) : screen === "game" ? (
            draftBlocked ? null : (
              <Suspense
                fallback={
                  <p className="py-20 text-center text-sm text-slate-500">
                    Öğrenme rotan açılıyor…
                  </p>
                }
              >
                <LearningGamePage
                  onlineOwner={onlineOwner}
                  online={online}
                  discardOnEntry={discardOnEntry}
                  onDiscardEntryHandled={() => setDiscardOnEntry(false)}
                  onOnlineFinished={refreshProgress}
                  words={library.words}
                  listWords={library.list}
                  preset={gamePreset}
                  onPresetHandled={clearGamePreset}
                  onBack={() => {
                    setDiscardOnEntry(false);
                    navigate("home");
                  }}
                  onNotify={notify}
                  onAddMany={addWords}
                  onApplyScores={applyScores}
                  onPersistSession={account.persist}
                  onCompleteSession={complete ? completeSession : undefined}
                  onOpenLibrary={() => navigateLibrary()}
                />
              </Suspense>
            )
          ) : (
            <Suspense
              fallback={
                <div className="flex min-h-56 items-center justify-center gap-2 text-sm text-slate-500">
                  <span className="size-5 animate-spin rounded-full border-2 border-slate-200 border-t-atlas-blue" />{" "}
                  Kütüphane açılıyor...
                </div>
              }
            >
              <WordLibraryPage
                key={initialGroup}
                initialGroup={initialGroup}
                activeView={libraryView}
                onViewChange={setLibraryView}
                words={library.words}
                loading={library.loading}
                verifyPlanWords={library.verifyPlanWords}
                loadError={library.loadError}
                automaticLegacyRepair={!!auth.user && !inspectorBlocked}
                accountId={auth.user?.id ?? null}
                cloudPlanEnabled={initial?.planProtocol === 1}
                onReload={library.reload}
                onRecoverEmpty={library.recoverEmpty}
                onSave={saveWord}
                onEdit={library.edit}
                onSaveProtected={saveWordProtected}
                listStudyWords={library.list}
                onAddMany={addWords}
                onRemove={library.remove}
                onRemoveMany={library.removeMany}
                onStudyGroup={studyDailyGroup}
                studyBlocked={inspectorBlocked}
                onNotify={notify}
              />
            </Suspense>
          )}
        </main>
        <AppFooter />
        {auth.user && (
          <AccountDialog
            open={accountOpen}
            onOpenChange={setAccountOpen}
            user={auth.user}
            onImportGuest={account.importGuest}
          />
        )}
        <PreferencesDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
        <AiChatWidget
          owner={auth.user?.id ?? null}
          onLogin={onLogin}
          assessmentActive={coachBlocked}
          assessmentPending={Boolean(onlineOwner && !online.checked && !online.error)}
          onOpenChange={setCoachOpen}
          onAssessment={() => {
            setDiscardOnEntry(false);
            if (online.view?.status === "active") online.setPractice(false);
            navigate("game");
          }}
          onAssessmentRejected={() => void online.refresh()}
          onCancelAssessment={() => {
            if (online.view?.status === "active") online.setPractice(false);
            setDiscardOnEntry(true);
            navigate("game");
          }}
        />
        <ToastContainer
          position="top-right"
          autoClose={3500}
          limit={3}
          newestOnTop
          closeOnClick={false}
          pauseOnFocusLoss
          aria-label={t("common.notifications")}
          toastClassName="atlas-toast"
          icon={AtlasToastIcon}
          closeButton={AtlasToastClose}
        />
      </div>
    </SentenceVocabularyProvider>
  );
}
