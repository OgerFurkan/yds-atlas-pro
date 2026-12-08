import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { OpenStudyTask } from "../model/daily-groups";

export function OpenStudyNotice({ study, onClose }: { study: OpenStudyTask; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
      <p className="text-sm font-semibold">
        {t(`library.daily.studyPicker.task_${study.kind}`)}
        {study.day && ` · ${t("library.daily.studyPicker.taskDay", { day: study.day })}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            onClose();
            study.resume();
          }}
        >
          {t(
            study.kind === "results"
              ? "library.daily.studyPicker.saveResults"
              : "taskIntro.continue",
          )}
        </Button>
        {study.cancel && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              onClose();
              study.cancel?.();
            }}
          >
            {t("taskIntro.discard")}
          </Button>
        )}
      </div>
    </section>
  );
}
