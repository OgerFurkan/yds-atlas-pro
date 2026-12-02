import { ArrowRight, RotateCcw } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";

export function DashboardStudySuggestion({
  reviewCount,
  onReview,
}: {
  reviewCount: number;
  onReview: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section className="focused-study" aria-labelledby="focused-study-title">
      <span className="focused-study__icon">
        <RotateCcw size={21} aria-hidden="true" />
      </span>
      <div className="focused-study__copy">
        <h2 id="focused-study-title">{t("dashboard.reviewTime")}</h2>
        <p>
          <Trans
            i18nKey="dashboard.reviewTimeDescription"
            count={reviewCount}
            components={{
              counter: <NumberTicker value={reviewCount} locale={i18n.language} changesOnly />,
            }}
          />
        </p>
      </div>
      <Button className="focused-study__action" variant="outline" onClick={onReview}>
        {t("dashboard.openReview")}
        <ArrowRight size={16} aria-hidden="true" />
      </Button>
    </section>
  );
}
