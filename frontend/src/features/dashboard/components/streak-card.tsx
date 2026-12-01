import { CalendarDays, ChevronDown, Circle, Dot, Minus } from "lucide-react";
import { useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import type { StreakHistory } from "../model/streak-calendar";
import { streakDayStatus } from "../model/streak-calendar";
import { StreakCalendar } from "./streak-calendar";
import { StreakFlame } from "./streak-flame";
import "./streak-calendar.css";

export function StreakCard({ streak }: { streak: StreakHistory }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(true);
  const panelId = useId();
  const weekdays = t("streak.weekdays", { returnObjects: true }) as readonly string[];

  return (
    <aside className="focused-streak" aria-label={t("streak.aria")}>
      <div className="focused-streak__summary">
        <div className="focused-streak__current">
          <StreakFlame size={35} />
          <div>
            <strong className="focused-streak__value">
              <span className="sr-only">{t("streak.days", { count: streak.current })}</span>
              <span aria-hidden="true">
                <Trans
                  i18nKey="streak.daysAnimated"
                  count={streak.current}
                  components={{
                    counter: (
                      <NumberTicker
                        value={streak.current}
                        locale={i18n.language}
                        changesOnly
                        decorative
                      />
                    ),
                  }}
                />
              </span>
            </strong>
            <span className="focused-streak__label">{t("streak.label")}</span>
          </div>
        </div>
        <ol className="focused-streak__week" aria-label={t("streak.thisWeek")}>
          {streak.week.map((day, index) => {
            const status = streakDayStatus(streak, day.date);
            return (
              <li
                key={day.date}
                data-streak-day={day.date}
                data-completed={day.completed}
                data-status={status}
                aria-current={day.today ? "date" : undefined}
              >
                <span>{weekdays[index]}</span>
                <span className="focused-streak__dot" title={day.date}>
                  <span className="sr-only">{t(`streak.${status}`)}</span>
                  {day.completed ? (
                    <StreakFlame />
                  ) : status === "future" ? (
                    <Minus size={11} aria-hidden="true" />
                  ) : status === "unknown" ? (
                    <Dot size={14} aria-hidden="true" />
                  ) : (
                    <Circle size={8} aria-hidden="true" />
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        <Button
          type="button"
          variant="ghost"
          className="focused-streak__trigger"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <CalendarDays size={16} aria-hidden="true" />
          {t("streak.calendar")}
          <ChevronDown className="focused-streak__chevron" size={19} aria-hidden="true" />
        </Button>
      </div>
      <div
        id={panelId}
        className="focused-streak__disclosure"
        data-open={open}
        aria-hidden={open ? undefined : true}
        inert={!open}
      >
        <div className="focused-streak__reveal">
          <StreakCalendar streak={streak} panelId={panelId} />
        </div>
      </div>
    </aside>
  );
}
