import { CalendarCheck, ChevronLeft, ChevronRight, Circle, Dot, Minus, Trophy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { timeZone } from "@/shared/lib/istanbul-date";
import { Button } from "@/shared/ui/button";
import {
  adjacentMonth,
  calendarMonthDays,
  monthStart,
  type StreakHistory,
  streakDayStatus,
} from "../model/streak-calendar";
import { StreakFlame } from "./streak-flame";

function CalendarMark({ status }: { status: ReturnType<typeof streakDayStatus> }) {
  if (status === "completed") return <StreakFlame />;
  if (status === "incomplete") return <Circle aria-hidden="true" size={9} strokeWidth={2} />;
  if (status === "future") return <Minus aria-hidden="true" size={11} />;
  return <Dot aria-hidden="true" size={14} />;
}

export function StreakCalendar({ streak, panelId }: { streak: StreakHistory; panelId: string }) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<string | null>(null);
  const latest = monthStart(streak.today);
  const first = monthStart(streak.firstKnownDay ?? streak.today);
  const month = selected && selected >= first && selected <= latest ? selected : latest;
  const prev = adjacentMonth(month, -1);
  const next = adjacentMonth(month, 1);
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR";
  const weekdays = t("streak.weekdays", { returnObjects: true }) as readonly string[];
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone });
  const dateLabel = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone });
  const dates = calendarMonthDays(month);
  const completed = dates.filter(({ date, inMonth }) => inMonth && streak.completed.has(date));
  const date = (key: string) => new Date(`${key}T12:00:00Z`);
  return (
    <section className="streak-calendar" aria-labelledby={`${panelId}-month`}>
      <div className="min-w-0">
        <div className="streak-calendar__month-bar">
          <h2 className="text-lg font-bold" id={`${panelId}-month`} aria-live="polite">
            {monthLabel.format(date(month))}
          </h2>
          <div className="flex shrink-0 gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label={t("streak.previousMonth")}
              aria-disabled={prev < first}
              onClick={() => {
                if (prev >= first) setSelected(prev);
              }}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={t("streak.nextMonth")}
              aria-disabled={next > latest}
              onClick={() => {
                if (next <= latest) setSelected(next === latest ? null : next);
              }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="streak-calendar__grid" aria-hidden="true">
          {weekdays.map((label) => (
            <span className="streak-calendar__weekday" key={label}>
              {label}
            </span>
          ))}
        </div>
        <ol
          className="streak-calendar__grid streak-calendar__days"
          aria-label={t("streak.calendarDays")}
        >
          {dates.map(({ date: day, inMonth }) => {
            if (!inMonth)
              return <li key={day} aria-hidden="true" className="streak-calendar__pad" />;
            const status = streakDayStatus(streak, day);
            return (
              <li
                key={day}
                className="streak-calendar__day"
                data-date={day}
                data-status={status}
                aria-current={day === streak.today ? "date" : undefined}
              >
                <time className="sr-only" dateTime={day}>
                  {dateLabel.format(date(day))}, {t(`streak.${status}`)}
                  {day === streak.today && `, ${t("streak.currentDay")}`}
                </time>
                <span aria-hidden="true">{Number(day.slice(-2))}</span>
                <CalendarMark status={status} />
              </li>
            );
          })}
        </ol>
        <ul className="streak-calendar__legend" aria-label={t("streak.calendarLegend")}>
          {(["completed", "incomplete", "unknown", "future"] as const).map((status) => (
            <li key={status} data-status={status}>
              <CalendarMark status={status} /> {t(`streak.marks.${status}`)}
            </li>
          ))}
          <li>
            <span className="streak-calendar__today-key" aria-hidden="true" />{" "}
            {t("streak.currentDay")}
          </li>
        </ul>
      </div>
      <div className="streak-calendar__stats">
        <div className="streak-calendar__metric" aria-live="polite">
          <span className="streak-calendar__metric-icon">
            <CalendarCheck size={19} aria-hidden="true" />
          </span>
          <p>{t(month === latest ? "streak.monthCurrent" : "streak.monthPast")}</p>
          <strong data-month-completions={completed.length}>
            {t("streak.days", { count: completed.length })}
          </strong>
        </div>
        <div className="streak-calendar__metric">
          <span className="streak-calendar__metric-icon">
            <Trophy size={18} aria-hidden="true" />
          </span>
          <p>{t("streak.best")}</p>
          <strong>{t("streak.days", { count: streak.longest })}</strong>
        </div>
        <p className="streak-calendar__note">
          {t(
            streak.todayCompleted
              ? "streak.completedToday"
              : streak.current
                ? "streak.continue"
                : "streak.start",
          )}
        </p>
      </div>
    </section>
  );
}
