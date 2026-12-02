import type { DashboardSummary, WordEntry } from "@yds-atlas/shared";
import {
  BookOpenCheck,
  BookPlus,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Circle,
  Dot,
  Minus,
  Trophy,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { timeZone } from "@/shared/lib/istanbul-date";
import { Button } from "@/shared/ui/button";
import { NumberTicker } from "@/shared/ui/number-ticker";
import { useDashboardSummary } from "../hooks/use-dashboard-summary";
import {
  adjacentMonth,
  calendarMonthDays,
  earliestCalendarMonth,
  monthActivity,
  monthCompletionSummary,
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

export function StreakDayCount({
  days,
  streakLabel = false,
}: {
  days: number;
  streakLabel?: boolean;
}) {
  const { t, i18n } = useTranslation();

  return (
    <>
      <span className="sr-only">
        {t(streakLabel ? "streak.streakLength" : "streak.days", { count: days })}
      </span>
      <span aria-hidden="true" className="streak-day-count">
        <NumberTicker value={days} locale={i18n.language} changesOnly decorative />
        <span className="streak-day-count__unit">
          {t(streakLabel ? "streak.current" : "streak.dayUnit", { count: days })}
        </span>
      </span>
    </>
  );
}

function CalendarMetric({
  icon,
  label,
  value,
  detail,
  unit,
  monthlyGoal,
}: {
  icon: ReactNode;
  label: string;
  value: number | null;
  detail: ReactNode;
  unit: "days" | "words";
  monthlyGoal?: boolean;
}) {
  const { t, i18n } = useTranslation();

  return (
    <div className="streak-calendar__metric">
      <p className="streak-calendar__metric-label">
        <span className="streak-calendar__metric-icon">{icon}</span>
        {label}
      </p>
      <strong
        className="streak-calendar__metric-value"
        data-month-completions={monthlyGoal ? (value ?? "unknown") : undefined}
      >
        {value === null ? (
          <span className="streak-day-count" aria-hidden="true">
            —
          </span>
        ) : unit === "days" ? (
          <StreakDayCount days={value} />
        ) : (
          <span className="streak-day-count">
            <NumberTicker value={value} locale={i18n.language} changesOnly />
            <span className="streak-day-count__unit">{t("streak.wordUnit", { count: value })}</span>
          </span>
        )}
      </strong>
      <p className="streak-calendar__metric-detail">{detail}</p>
    </div>
  );
}

export function StreakCalendar({
  streak,
  panelId,
  words,
  summary,
}: {
  streak: StreakHistory;
  panelId: string;
  words: readonly WordEntry[] | null;
  summary: DashboardSummary | null;
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<string | null>(null);
  const latest = monthStart(streak.today);
  const first = summary?.earliestMonth ?? earliestCalendarMonth(streak, words);
  const month = selected && selected >= first && selected <= latest ? selected : latest;
  const [refresh, setRefresh] = useState(0);
  const requestMonth = summary && month !== summary.month ? month : null;
  const remote = useDashboardSummary(
    requestMonth ? (summary?.owner ?? null) : null,
    requestMonth,
    summary,
    streak.today,
    refresh,
  );
  const selectedSummary = requestMonth ? remote.summary : summary;
  const prev = adjacentMonth(month, -1);
  const next = adjacentMonth(month, 1);
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "tr-TR";
  const weekdays = t("streak.weekdays", { returnObjects: true }) as readonly string[];
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone });
  const dateLabel = new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone });
  const dates = calendarMonthDays(month);
  const monthSummary = summary
    ? { completed: selectedSummary?.completed ?? 0, known: selectedSummary?.known ?? 0 }
    : monthCompletionSummary(streak, dates);
  const activity = summary
    ? { added: selectedSummary?.added ?? null, practiced: selectedSummary?.practiced ?? null }
    : monthActivity(streak, month, words);
  const detailKey = remote.error ? "dashboard.summaryUnavailable" : "dashboard.summaryLoading";
  const gapToBest = streak.longest - streak.current;
  const recordDetail = !streak.longest
    ? t("streak.firstRecord")
    : !gapToBest
      ? t("streak.recordMatched")
      : t("streak.daysToRecord", { count: gapToBest });
  const date = (key: string) => new Date(`${key}T12:00:00Z`);
  return (
    <section className="streak-calendar" aria-labelledby={`${panelId}-month`}>
      <div className="min-w-0">
        <div className="streak-calendar__month-bar">
          <div className="streak-calendar__navigation">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("streak.previousMonth")}
              aria-disabled={prev < first}
              onClick={() => {
                if (prev >= first) setSelected(prev);
              }}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </Button>
            <h2 id={`${panelId}-month`} aria-live="polite">
              {monthLabel.format(date(month))}
            </h2>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("streak.nextMonth")}
              aria-disabled={next > latest}
              onClick={() => {
                if (next <= latest) setSelected(next === latest ? null : next);
              }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="streak-calendar__month-shortcut"
              aria-label={t("streak.currentMonth")}
              title={t("streak.currentMonth")}
              aria-disabled={month === latest}
              onClick={() => setSelected(null)}
            >
              <CalendarDays size={16} aria-hidden="true" />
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
            const status = summary
              ? (selectedSummary?.days[day] ?? (day > streak.today ? "future" : "unknown"))
              : streakDayStatus(streak, day);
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
        <CalendarMetric
          icon={<CalendarCheck size={16} aria-hidden="true" />}
          label={t("streak.monthCompleted")}
          value={monthSummary.known ? monthSummary.completed : null}
          detail={
            requestMonth && !selectedSummary ? (
              <span role={remote.error ? "alert" : "status"}>
                {t(detailKey)}
                {remote.error && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRefresh((value) => value + 1)}
                  >
                    {t("dashboard.retry")}
                  </Button>
                )}
              </span>
            ) : monthSummary.known ? (
              t("streak.monthResult", monthSummary)
            ) : (
              t("streak.monthUnknown")
            )
          }
          unit="days"
          monthlyGoal
        />
        <CalendarMetric
          icon={<BookOpenCheck size={16} aria-hidden="true" />}
          label={t("streak.monthPracticed")}
          value={activity.practiced}
          detail={t(
            activity.practiced === null ? "streak.practiceUnknown" : "streak.practiceProof",
          )}
          unit="words"
        />
        <CalendarMetric
          icon={<BookPlus size={16} aria-hidden="true" />}
          label={t("streak.monthAdded")}
          value={activity.added}
          detail={t(activity.added === null ? "streak.libraryPending" : "streak.libraryOnly")}
          unit="words"
        />
        <CalendarMetric
          icon={<Trophy size={16} aria-hidden="true" />}
          label={t("streak.bestAllTime")}
          value={streak.longest || (streak.firstKnownDay ? 0 : null)}
          detail={recordDetail}
          unit="days"
        />
      </div>
    </section>
  );
}
