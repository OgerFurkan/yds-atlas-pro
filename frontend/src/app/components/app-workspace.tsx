import type { WordGroup } from "@yds-atlas/shared";
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { LearningGamePage } from "@/features/learning-game/components/learning-game-page";
import { useOnlineAssessment } from "@/features/learning-game/hooks/use-online-assessment";
import { useResponsiveStudy } from "@/features/learning-game/hooks/use-responsive-study";
import { useTrainingFlow } from "@/features/learning-game/hooks/use-training-flow";
import "react-toastify/dist/ReactToastify.css";

import { AppFooter } from "@/app/components/app-footer";
import { AppHeader } from "@/app/components/app-header";
import { useHashScreen } from "@/app/hooks/use-hash-screen";
import { useNotify } from "@/app/hooks/use-notify";
import { useStudyNavigation } from "@/app/hooks/use-study-navigation";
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
  subscribeGameChanges,
} from "@/features/learning-game/task-storage";
import { INSPECTOR_UI_ENABLED } from "@/features/word-inspector/api/word-inspector-api";
import type { LibraryView } from "@/features/word-library/components/library-view-tabs";
import { wordLibraryActions } from "@/features/word-library/model/word-library-actions";
import { PreferencesDialog } from "@/shared/ui/preferences-dialog";
import { SentenceVocabularyProvider } from "@/shared/vocabulary/sentence-vocabulary-provider";
import { WorkspaceToasts } from "./workspace-toasts";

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
  const draftBlocked = !!initial?.sessionConflict;
  const localWriteBlocked = useSyncExternalStore(subscribeGameChanges, hasActiveLocalGame);
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { screen, navigate } = useHashScreen();
  const onlineOwner = initial?.onlineProtocol === 1 ? auth.user?.id : undefined;
  const assessment = useOnlineAssessment(onlineOwner, true, screen === "game");
  const completedAssessment = assessment.view?.status === "complete" ? assessment.view.id : null;
  const lastRefreshedAssessment = useRef<string | null>(null);
  useEffect(() => {
    if (!completedAssessment || lastRefreshedAssessment.current === completedAssessment) return;
    lastRefreshedAssessment.current = completedAssessment;
    void refreshProgress().catch(() =>
      notify.error("Sonuç kaydedildi. Hesap verilerini yeniden yükle."),
    );
  }, [completedAssessment, notify, refreshProgress]);
  const responsive = useResponsiveStudy(assessment, onlineOwner, library.words);
  const training = useTrainingFlow(assessment, onlineOwner);
  const online = { ...assessment, responsive, training };
  const coachSession = useSyncExternalStore(subscribeGameChanges, hasCoachLocalGame);
  const activeOnline = online.view?.status === "active";
  const assessmentPending = Boolean(onlineOwner && !online.checked && !online.error);
  const inspectorBlocked = coachSession || activeOnline || assessmentPending;
  const libraryWriteBlocked =
    localWriteBlocked || draftBlocked || activeOnline || assessmentPending;
  const coachBlocked = draftBlocked || coachSession || activeOnline;
  const [libraryView, setLibraryView] = useState<LibraryView>(() =>
    sessionStorage.getItem("atlas:daily-plan-help") === "1" ? "plan" : "words",
  );
  const [initialGroup, setInitialGroup] = useState<WordGroup | "all">("all");
  const {
    discardOnEntry,
    resumeOnEntry,
    clearTaskEntry,
    gamePreset,
    setGamePreset,
    clearGamePreset,
    openAssessment,
    studyDailyGroup,
    openStudy,
  } = useStudyNavigation(online, navigate, notify);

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

  const { saveWord, saveWordProtected, addWords } = wordLibraryActions(
    library,
    auth.user?.id,
    libraryWriteBlocked,
  );

  return (
    <SentenceVocabularyProvider
      userId={auth.user?.id}
      enabled={screen !== "game"}
      allowPoolLookup={!!auth.user && !inspectorBlocked}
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
            clearTaskEntry();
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
          {draftBlocked && (
            <div id="atlas-draft-resolution" tabIndex={-1}>
              {draftNotice}
            </div>
          )}
          {!draftBlocked && draftNotice}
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
          ) : screen === "game" && draftBlocked ? null : screen === "game" ? (
            <Suspense
              fallback={
                <p className="py-20 text-center text-sm text-slate-500">Öğrenme rotan açılıyor…</p>
              }
            >
              <LearningGamePage
                onlineOwner={onlineOwner}
                online={online}
                discardOnEntry={discardOnEntry}
                resumeOnEntry={resumeOnEntry}
                onDiscardEntryHandled={clearTaskEntry}
                words={library.words}
                listWords={onlineOwner && !online.practice ? library.listForStudy : library.list}
                preset={gamePreset}
                onPresetHandled={clearGamePreset}
                onBack={() => {
                  clearTaskEntry();
                  navigate("home");
                }}
                onNotify={notify}
                onAddMany={addWords}
                onApplyScores={applyScores}
                onPersistSession={account.persist}
                onReloadLegacySession={account.reloadLegacySession}
                onCompleteSession={complete ? completeSession : undefined}
                onOpenLibrary={() => navigateLibrary()}
              />
            </Suspense>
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
                automaticLegacyRepair={!!auth.user && !libraryWriteBlocked}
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
                studyBlocked={draftBlocked || !!openStudy || assessmentPending}
                canRestudy={!auth.user || Boolean(onlineOwner && initial?.planProtocol === 1)}
                openStudy={draftBlocked ? undefined : openStudy}
                studyDraftConflict={draftBlocked}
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
          assessmentPending={assessmentPending}
          onOpenChange={(open) => open && void online.refresh()}
          draftConflict={draftBlocked}
          onAssessment={() => {
            if (draftBlocked) document.getElementById("atlas-draft-resolution")?.focus();
            else openAssessment(false);
          }}
          onAssessmentRejected={() => void online.refresh()}
          onCancelAssessment={draftBlocked ? undefined : () => openAssessment(true)}
        />
        <WorkspaceToasts />
      </div>
    </SentenceVocabularyProvider>
  );
}
