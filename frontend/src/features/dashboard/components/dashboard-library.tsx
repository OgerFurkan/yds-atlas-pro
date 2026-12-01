import { ArrowRight, BadgeCheck, CirclePlus, LibraryBig, RotateCcw, Target } from "lucide-react";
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
    tone: "violet",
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
  onAddWord,
  onOpenLibrary,
}: {
  counts: WordCounts | null;
  onAddWord: () => void;
  onOpenLibrary: (group?: GroupFilter) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="focused-library" aria-labelledby="focused-library-heading">
      <div className="focused-library__heading">
        <h2 id="focused-library-heading">{t("dashboard.summary")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" type="button" onClick={() => onOpenLibrary()}>
            {t("dashboard.openLibrary")} <ArrowRight size={15} />
          </Button>
          <Button variant="outline" size="sm" type="button" onClick={onAddWord}>
            <CirclePlus size={17} /> {t("dashboard.addWord")}
          </Button>
        </div>
      </div>
      <div className="focused-library__grid">
        {modules.map(({ group, label, hint, ...card }) => (
          <AtlasModuleCard
            key={group}
            {...card}
            label={t(label)}
            value={counts?.[group] ?? null}
            hint={t(hint)}
            onClick={() => onOpenLibrary(group)}
          />
        ))}
      </div>
    </section>
  );
}
