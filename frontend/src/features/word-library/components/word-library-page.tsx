import type { WordEdit, WordEntry, WordInput } from "@yds-atlas/shared";
import { CirclePlus, ListFilter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BulkWordDialog } from "@/features/word-library/components/bulk-word-dialog";
import { DailyPlanView } from "@/features/word-library/components/daily-plan-view";
import { LibraryStatus } from "@/features/word-library/components/library-status";
import { LibrarySummary } from "@/features/word-library/components/library-summary";
import {
  type LibraryView,
  LibraryViewTabs,
} from "@/features/word-library/components/library-view-tabs";
import { LocalFixtureControls } from "@/features/word-library/components/local-fixture-controls";
import { WordFormDialog } from "@/features/word-library/components/word-form-dialog";
import { useDailyPlan } from "@/features/word-library/hooks/use-daily-plan";
import { useWordLibraryView } from "@/features/word-library/hooks/use-word-library-view";
import { useWordSelection } from "@/features/word-library/hooks/use-word-selection";
import type { DailyGroup, OpenStudyTask } from "@/features/word-library/model/daily-groups";
import type { WordAddMode } from "@/features/word-library/model/manual-word-import";
import type { WordFillProgress } from "@/features/word-library/model/prepare-word-inputs";
import type { GroupFilter } from "@/features/word-library/model/word-library-view";
import { ApiError } from "@/shared/api/api-client";
import type { Notify } from "@/shared/lib/notify";
import { localFixtureProfile } from "@/shared/lib/storage-scope";
import { Button } from "@/shared/ui/button";
import { useAccountPlan } from "../hooks/use-account-plan";
import { useLibraryMaintenance } from "../hooks/use-library-maintenance";
import { useLibraryMutations } from "../hooks/use-library-mutations";
import { useLibraryGuide } from "./library-guide";
import { LibraryMaintenance } from "./library-maintenance";
import { LibraryPlanReconciliation, PendingPlanCommand } from "./library-plan-reconciliation";
import { LibraryWords } from "./library-words";

export interface WordLibraryPageProps {
  initialGroup?: GroupFilter;
  activeView: LibraryView;
  onViewChange: (view: LibraryView) => void;
  words: WordEntry[];
  loading: boolean;
  verifyPlanWords: (words: WordEntry[]) => boolean;
  loadError: string;
  automaticLegacyRepair?: boolean;
  studyBlocked?: boolean;
  canRestudy?: boolean;
  openStudy?: OpenStudyTask;
  studyDraftConflict?: boolean;
  cloudPlanEnabled?: boolean;
  accountId?: string | null;
  onReload: () => void;
  onRecoverEmpty?: () => Promise<void>;
  onSave: (
    input: WordInput,
    onProgress?: (progress: WordFillProgress) => void,
    mode?: WordAddMode,
  ) => Promise<void>;
  onSaveProtected: (
    input: WordInput,
    id: string,
    expectedUpdatedAt: string,
    signal?: AbortSignal,
  ) => Promise<WordEntry>;
  onEdit: (patch: WordEdit, id: string, expectedUpdatedAt: string) => Promise<void>;
  listStudyWords: () => WordEntry[];
  onAddMany: (
    words: WordInput[],
    onProgress?: (progress: WordFillProgress) => void,
    mode?: WordAddMode,
    persist?: (prepared: WordInput[]) => Promise<{ added: number; duplicates: number }>,
    signal?: AbortSignal,
  ) => Promise<{ added: number; duplicates: number }>;
  onRemove: (id: string) => Promise<void>;
  onRemoveMany: (ids: string[], beforeRemove?: () => void) => Promise<void>;
  onStudyGroup: (group: DailyGroup, dayStudy?: boolean) => void;
  onNotify: Notify;
}

export function WordLibraryPage({
  initialGroup = "all",
  activeView,
  onViewChange,
  words,
  loading,
  verifyPlanWords,
  loadError,
  automaticLegacyRepair = false,
  studyBlocked = false,
  canRestudy = false,
  openStudy,
  studyDraftConflict,
  accountId = null,
  cloudPlanEnabled = false,
  onReload,
  onRecoverEmpty,
  onSave,
  onSaveProtected,
  onEdit,
  listStudyWords,
  onAddMany,
  onRemove,
  onRemoveMany,
  onStudyGroup,
  onNotify,
}: WordLibraryPageProps) {
  const { t } = useTranslation();
  const view = useWordLibraryView(words, initialGroup);
  const local = useDailyPlan(words, verifyPlanWords, !cloudPlanEnabled && !loading && !loadError);
  const cloud = useAccountPlan(
    cloudPlanEnabled ? accountId : null,
    words,
    verifyPlanWords,
    !loading && !loadError,
  );
  const daily = cloudPlanEnabled ? cloud : local;
  const selection = useWordSelection();
  const maintenance = useLibraryMaintenance({ words, automaticLegacyRepair, accountId, onNotify });
  const libraryGuide = useLibraryGuide({ activeView });
  const [planReviewOpen, setPlanReviewOpen] = useState(false);
  const [startingStudy, setStartingStudy] = useState(false);
  const studyStart = useRef<AbortController | null>(null);
  useEffect(() => () => studyStart.current?.abort(), []);
  async function startStudy(group: DailyGroup, dayStudy?: boolean) {
    if (!cloudPlanEnabled || !dayStudy) {
      onStudyGroup(group, dayStudy);
      return true;
    }
    if (studyStart.current || cloud.busy) return false;
    const operation = new AbortController();
    studyStart.current = operation;
    setStartingStudy(true);
    try {
      const result = await cloud.ensureStudyDay(
        group.day,
        group.playableWords.map(({ id }) => id),
        operation.signal,
      );
      if (operation.signal.aborted) return false;
      if (result === "review") {
        setPlanReviewOpen(true);
        return true;
      }
      if (result === "changed") {
        onNotify.error(t("library.daily.studyPicker.planChanged"));
        return false;
      }
      onStudyGroup(group, dayStudy);
      return true;
    } catch (error) {
      if (!operation.signal.aborted)
        onNotify.error(
          t(
            error instanceof ApiError && error.code === "PLAN_CONFLICT"
              ? "library.daily.studyPicker.planChanged"
              : "library.daily.studyPicker.planSaveFailed",
          ),
        );
      return false;
    } finally {
      studyStart.current = null;
      if (!operation.signal.aborted) setStartingStudy(false);
    }
  }
  const {
    formOpen,
    bulkOpen,
    setBulkOpen,
    bulkTargetDay,
    setBulkTargetDay,
    editingWord,
    createTargetDay,
    bulkAddForDay,
    openGeneralBulk,
    bulkAssignWordIds,
    addManyToTargetDay,
    saveWord,
    editWord,
    addWordToDay,
    assignWord,
    removeWordFromDay,
    clearPlanDay,
    getDayRemoval,
    deleteDayWords,
    syncRemovalDay,
    openCreate,
    changeFormOpen,
    deleteWord,
    deleteSelection,
    deleteAll,
  } = useLibraryMutations({
    words,
    accountId,
    cloudPlanEnabled,
    selection,
    daily,
    local,
    cloud,
    listStudyWords,
    onReload,
    onAddMany,
    onSave,
    onRemoveMany,
    onRemove,
    onNotify,
  });
  if (cloudPlanEnabled && cloud.pending && !cloud.busy && !loading && !loadError && !cloud.loading)
    return (
      <PendingPlanCommand
        cloud={cloud}
        onConfirmed={() => {
          if (bulkTargetDay !== null) {
            setBulkOpen(false);
            setBulkTargetDay(null);
          }
          if (createTargetDay !== null) changeFormOpen(false);
          onReload();
        }}
      />
    );
  if (loading || loadError || daily.error || cloud.loading)
    return (
      <LibraryStatus
        loading={loading || cloud.loading}
        loadError={loadError || daily.error}
        onReload={() => {
          cloud.refresh();
          onReload();
        }}
        onRecoverEmpty={onRecoverEmpty}
      />
    );

  return (
    <>
      <div
        id="library-page-header"
        className="mb-5 flex items-end justify-between gap-5 border-b border-border pb-5 max-sm:flex-col max-sm:items-stretch"
      >
        <div>
          <h1 className="mb-1 font-display text-[clamp(2rem,3.4vw,3.1rem)] font-semibold leading-tight tracking-tight text-foreground">
            {t("library.title")}
          </h1>
          <p className="text-sm text-atlas-muted">{t("library.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:[&>button]:flex-1">
          {activeView === "words" && (
            <Button variant="secondary" type="button" onClick={openGeneralBulk}>
              <ListFilter size={16} /> {t("library.bulkAdd")}
            </Button>
          )}
          <Button type="button" onClick={openCreate}>
            <CirclePlus size={17} /> {t("library.add")}
          </Button>
        </div>
      </div>

      {import.meta.env.DEV && localFixtureProfile && !accountId && !loading && !loadError && (
        <LocalFixtureControls
          onChange={() => {
            onReload();
            onViewChange("plan");
          }}
        />
      )}
      <div id="library-view-tabs" className="mt-5">
        <LibraryViewTabs
          value={activeView}
          wordCount={words.length}
          activeDays={daily.plan.activeDays}
          onChange={onViewChange}
        />
      </div>

      {activeView === "plan" && cloudPlanEnabled && (cloud.choice || planReviewOpen) && (
        <div className="mt-3 flex justify-end">
          <LibraryPlanReconciliation
            cloud={cloud}
            words={words}
            open={planReviewOpen}
            onOpenChange={setPlanReviewOpen}
          />
        </div>
      )}
      {activeView === "plan" ? (
        <DailyPlanView
          key={accountId}
          plan={daily.plan}
          groupSize={daily.groupSize}
          words={words}
          error={daily.error}
          onGroupSizeChange={daily.setGroupSize}
          onStudyGroup={startStudy}
          startingStudy={startingStudy}
          canRestudy={canRestudy}
          openStudy={openStudy}
          studyDraftConflict={studyDraftConflict}
          onSaveStudyWord={onSaveProtected}
          listStudyWords={listStudyWords}
          studyBlocked={studyBlocked}
          accountId={accountId}
          planSynced={cloudPlanEnabled}
          onAddWord={openCreate}
          onBulkAdd={openGeneralBulk}
          onBulkAddForDay={bulkAddForDay}
          onBulkAssignWordIds={bulkAssignWordIds}
          onCreateForDay={addWordToDay}
          onAssignWord={assignWord}
          onRemoveFromDay={removeWordFromDay}
          onClearDay={clearPlanDay}
          getDayRemoval={getDayRemoval}
          onDeleteDayWords={deleteDayWords}
          onSyncRemovalDay={syncRemovalDay}
          onEditWord={editWord}
          onDeleteWord={(word) => void deleteWord(word)}
        />
      ) : (
        <>
          <div id="library-word-controls" className="mt-4">
            <LibrarySummary counts={view.counts} onDeleteAll={() => void deleteAll()} />
            <LibraryMaintenance
              maintenance={maintenance}
              words={words}
              loading={loading}
              loadError={loadError}
              automaticLegacyRepair={automaticLegacyRepair}
              accountId={accountId}
              onSaveProtected={onSaveProtected}
              onNotify={onNotify}
            />
          </div>

          <LibraryWords
            view={view}
            selection={selection}
            hasWords={words.length > 0}
            openCreate={openCreate}
            openGeneralBulk={openGeneralBulk}
            editWord={editWord}
            deleteWord={deleteWord}
            deleteSelection={deleteSelection}
          />
        </>
      )}
      {libraryGuide}
      {formOpen && (
        <WordFormDialog
          key={editingWord?.id ?? "new-word"}
          canUseAi={Boolean(accountId)}
          open
          word={editingWord}
          onOpenChange={changeFormOpen}
          onSave={saveWord}
          onEdit={onEdit}
          onNotify={onNotify}
        />
      )}
      {bulkOpen && (
        <BulkWordDialog
          open
          targetDay={bulkTargetDay ?? undefined}
          onOpenChange={(open) => {
            setBulkOpen(open);
            if (!open) setBulkTargetDay(null);
          }}
          onAddMany={addManyToTargetDay}
          canUseAi={Boolean(accountId)}
          onNotify={onNotify}
        />
      )}
    </>
  );
}
