import type { DashboardSummary, WordEntry } from "@yds-atlas/shared";
import { CalendarDays, ChevronDown, Circle, Dot, Minus } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/shared/ui/button";
import type { StreakHistory } from "../model/streak-calendar";
import { streakDayStatus } from "../model/streak-calendar";
import { StreakCalendar, StreakDayCount } from "./streak-calendar";
import { StreakFlame } from "./streak-flame";
import "./streak-calendar.css";

export function StreakCard({
  streak,
  words,
  summary,
}: {
  streak: StreakHistory | null;
  words: readonly WordEntry[] | null;
  summary: DashboardSummary | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const note = !streak?.firstKnownDay
    ? "noHistory"
    : streak.todayCompleted
      ? "completedToday"
      : streak.current
        ? "continue"
        : "start";
  const weekdays = t("streak.weekdays", { returnObjects: true }) as readonly string[];

  return (
    <aside className="focused-streak" data-calendar-open={open} aria-label={t("streak.aria")}>
      <div className="focused-streak__summary">
        <div className="focused-streak__current">
          <StreakFlame size={35} />
          <strong className="focused-streak__value">
            {streak ? (
              <StreakDayCount days={streak.current} streakLabel />
            ) : (
              <span className="focused-goal__skeleton h-[0.75em] w-[1.65em]" aria-hidden="true" />
            )}
          </strong>
        </div>
        {open && <p className="focused-streak__label">{t(`streak.${note}`)}</p>}
        <ol className="focused-streak__week" hidden={open} aria-label={t("streak.thisWeek")}>
          {streak
            ? streak.week.map((day, index) => {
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
              })
            : weekdays.map((day) => (
                <li key={day}>
                  <span>{day}</span>
                  <span aria-hidden="true" className="focused-streak__dot focused-goal__skeleton" />
                </li>
              ))}
        </ol>
        <Button
          type="button"
          variant="ghost"
          className="focused-streak__trigger"
          aria-label={t("streak.calendar")}
          aria-expanded={open}
          disabled={!streak}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          <CalendarDays size={16} aria-hidden="true" />
          <span className="focused-streak__trigger-label">{t("streak.calendar")}</span>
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
          {streak && (
            <StreakCalendar streak={streak} panelId={panelId} words={words} summary={summary} />
          )}
        </div>
      </div>
    </aside>
  );
}
