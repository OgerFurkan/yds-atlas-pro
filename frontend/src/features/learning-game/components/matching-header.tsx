import { Languages, Link2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";

export function MatchingHeader({
  practice,
  showDescription,
  matchedCount,
  total,
}: {
  practice?: boolean;
  showDescription: boolean;
  matchedCount: number;
  total: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="lesson-matching-header">
      <div
        id="matching-intro"
        className={cn(
          "space-y-2 text-center",
          practice && "flex items-center justify-center gap-2 space-y-0",
        )}
      >
        <span
          className={cn(
            "mx-auto grid size-12 place-items-center rounded-2xl bg-blue-50 text-atlas-blue",
            practice && "mx-0 size-8 rounded-lg",
          )}
        >
          <Languages size={practice ? 17 : 25} />
        </span>
        <h2
          className={cn(
            "text-2xl font-bold tracking-tight text-atlas-navy",
            practice && "text-base",
          )}
        >
          {t("game.matchingTitle")}
        </h2>
        {showDescription && (
          <p className="mx-auto max-w-lg text-sm leading-6 text-slate-500">
            {t("game.matchingDescription")}
          </p>
        )}
      </div>
      <div
        className={cn(
          "lesson-matching-tally flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600",
          practice && "rounded-lg px-3 py-1.5",
        )}
      >
        <span className="flex items-center gap-2">
          <Link2 size={16} /> {t("game.matchingSet")}
        </span>
        <span>
          {matchedCount} / {total} {t("game.matched")}
        </span>
      </div>
    </div>
  );
}
