import { ArrowRight, BadgeCheck, LibraryBig, RotateCcw, Target } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { GroupFilter, WordCounts } from "@/shared/vocabulary/word-groups";
import { AtlasModuleCard } from "./atlas-module-card";
import "./dashboard-library.css";

const modules = [
  {
    group: "all",
    label: "dashboard.total",
    hint: "dashboard.totalHint",
    tone: "neutral",
    icon: LibraryBig,
    image: { src: "/brand/atlas-library-total.webp", width: 621, height: 610 },
  },
  {
    group: "hard",
    label: "dashboard.hard",
    hint: "dashboard.hardHint",
    tone: "amber",
    icon: Target,
    image: { src: "/brand/atlas-library-difficult.webp", width: 667, height: 614 },
  },
  {
    group: "review",
    label: "dashboard.review",
    hint: "dashboard.reviewHint",
    tone: "blue",
    icon: RotateCcw,
    image: { src: "/brand/atlas-library-review.webp", width: 625, height: 613 },
  },
  {
    group: "learned",
    label: "dashboard.learned",
    hint: "dashboard.learnedHint",
    tone: "green",
    icon: BadgeCheck,
    image: { src: "/brand/atlas-library-learned.webp", width: 671, height: 619 },
  },
] as const;

export function DashboardLibrary({
  counts,
  loading,
  onOpenLibrary,
}: {
  counts: WordCounts | null;
  loading: boolean;
  onOpenLibrary?: (group?: GroupFilter) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="focused-library" aria-labelledby="focused-library-heading">
      <div className="focused-library__heading">
        <h2 id="focused-library-heading" className="focused-section-heading">
          <LibraryBig size={21} strokeWidth={1.7} aria-hidden="true" />
          {t("dashboard.summary")}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={!onOpenLibrary}
          onClick={() => onOpenLibrary?.()}
        >
          {t("dashboard.openLibrary")} <ArrowRight size={15} aria-hidden="true" />
        </Button>
      </div>
      <div className="focused-library__grid">
        {modules.map(({ group, label, hint, ...card }) => (
          <AtlasModuleCard
            key={group}
            {...card}
            label={t(label)}
            value={counts?.[group] ?? null}
            loading={loading}
            hint={
              counts === null
                ? t(loading ? "dashboard.summaryLoading" : "dashboard.summaryUnavailable")
                : t(counts[group] === 0 ? `dashboard.emptyLibraryGroup.${group}` : hint)
            }
            onClick={onOpenLibrary && (() => onOpenLibrary(group))}
          />
        ))}
      </div>
    </section>
  );
}
