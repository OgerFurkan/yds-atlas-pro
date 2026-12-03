import { LibraryBig, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import type { WordCounts } from "../model/word-library-view";

export function LibrarySummary({
  counts,
  onDeleteAll,
}: {
  counts: WordCounts;
  onDeleteAll: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section
      className="flex min-h-[84px] flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-slate-200 bg-white px-4 py-3"
      aria-label={t("library.summary")}
    >
      <div className="flex items-center gap-3 border-r border-slate-200 pr-5 max-sm:pr-3">
        <span className="grid size-10 place-items-center rounded-lg bg-sky-50 text-atlas-blue">
          <LibraryBig size={23} />
        </span>
        <div>
          <small className="block text-sm font-bold tracking-[.8px] text-slate-400">
            {t("library.inLibrary")}
          </small>
          <strong className="text-lg leading-tight text-atlas-ink">
            <NumberTicker value={counts.all} locale={i18n.language} changesOnly />{" "}
            <span className="text-xs font-medium text-atlas-muted">
              {t("library.word", { count: counts.all })}
            </span>
          </strong>
        </div>
      </div>
      <div className="flex flex-1 items-center gap-5 max-sm:order-3 max-sm:w-full max-sm:flex-none max-sm:justify-between max-sm:border-t max-sm:border-slate-200 max-sm:pt-3">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
          <i className="size-1.5 rounded-full bg-atlas-orange" />
          <NumberTicker value={counts.hard} locale={i18n.language} changesOnly />{" "}
          {t("library.hardCount")}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
          <i className="size-1.5 rounded-full bg-amber-500" />
          <NumberTicker value={counts.review} locale={i18n.language} changesOnly />{" "}
          {t("library.reviewCount")}
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
          <i className="size-1.5 rounded-full bg-emerald-600" />
          <NumberTicker value={counts.learned} locale={i18n.language} changesOnly />{" "}
          {t("library.learnedCount")}
        </span>
      </div>
      <Button
        variant="destructive"
        size="sm"
        type="button"
        onClick={onDeleteAll}
        disabled={!counts.all}
      >
        <Trash2 size={15} /> {t("library.deleteAll")}
      </Button>
    </section>
  );
}
