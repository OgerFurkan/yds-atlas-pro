import { Compass, Lightbulb, Quote } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { enDiscovery } from "@/shared/i18n/locales/en/discovery";
import { Button } from "@/shared/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { SentenceWordTooltips } from "@/shared/vocabulary/sentence-word-tooltips";
import { discoveryAnswers, useDiscoveryPublication } from "../hooks/use-discovery-publication";
import {
  type AcademicExpression,
  discoveryFor,
  expressionLibraryInput,
} from "../model/daily-discovery";
import { deviceTimeZone, discoveryDayFormatter } from "../model/discovery-clock";
import {
  AddToLibrary,
  DiscoveryCard,
  type DiscoveryLibrary,
  discoveryInspectorAction,
  Listen,
  SaveSpace,
} from "./daily-discovery-card";
import { DailyExam } from "./daily-discovery-exam";
import { DiscoveryClock } from "./discovery-clock";
import "./daily-discovery.css";

export type { DiscoveryLibrary } from "./daily-discovery-card";

function DailyExpression({
  item,
  library,
}: {
  item: AcademicExpression;
  library: DiscoveryLibrary;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage === "en" ? "en" : "tr";
  return (
    <DiscoveryCard
      tone="academic"
      heading={t("discovery.expressionTitle")}
      intro={
        <>
          <p className="atlas-discovery-card__instruction">{t(`discovery.${item.kind}`)}</p>
          <p className="atlas-discovery-card__expression" lang="en">
            <mark>{item.term}</mark>
          </p>
          <p className="atlas-discovery-card__meaning" lang="tr">
            {item.tr}
          </p>
        </>
      }
    >
      <Tabs defaultValue="example" className="atlas-discovery-card__tabs">
        <TabsList className="atlas-discovery-card__tab-list">
          <TabsTrigger value="example">
            <Quote aria-hidden="true" strokeWidth={1.75} />
            {t("discovery.example")}
          </TabsTrigger>
          <TabsTrigger value="usage">
            <Lightbulb aria-hidden="true" strokeWidth={1.75} />
            {t("discovery.usage")}
          </TabsTrigger>
        </TabsList>
        <div className="atlas-discovery-card__tab-panels">
          <TabsContent
            className="atlas-discovery-card__panel atlas-discovery-card__panel--example"
            value="example"
            forceMount
          >
            <blockquote lang="en">
              <SentenceWordTooltips
                text={item.sentence}
                renderAction={(entry) => discoveryInspectorAction(entry, library)}
              />
            </blockquote>
            <p lang="tr" className="atlas-discovery-card__translation">
              <em>{item.translation}</em>
            </p>
          </TabsContent>
          <TabsContent className="atlas-discovery-card__panel" value="usage" forceMount>
            <p>{item.tip[lang]}</p>
          </TabsContent>
        </div>
      </Tabs>
      <div className="atlas-discovery-card__result">
        <div className="atlas-discovery-card__related">
          <p>{t("discovery.related")}</p>
          <ul lang="en">
            {item.related.map((word) => (
              <li key={word}>{word}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="atlas-discovery-card__stack atlas-discovery-card__footer">
        <SaveSpace library={library} />
        <div className="atlas-discovery-card__actions">
          <AddToLibrary
            input={expressionLibraryInput(item, enDiscovery[item.kind])}
            library={library}
          />
          <Listen term={item.term} />
        </div>
      </div>
    </DiscoveryCard>
  );
}

export function DailyDiscovery({
  library,
  bootstrapping = false,
}: {
  library: DiscoveryLibrary;
  bootstrapping?: boolean;
}) {
  const [date, setDate] = useState(() => {
    const zone = deviceTimeZone();
    return { zone, day: discoveryDayFormatter(zone)(Date.now()) };
  });
  const { day, zone } = date;
  const [retry, setRetry] = useState(0);
  const published = useDiscoveryPublication(day, zone, library.owner, retry, !bootstrapping);
  const { t } = useTranslation();
  const id = useId();
  const content = published.publication ?? (published.state === "local" ? discoveryFor(day) : null);
  const packageData = published.publication;
  const [saving, setSaving] = useState(false);
  const inflight = useRef(false);
  const controls: DiscoveryLibrary = {
    ...library,
    saving,
    async save(input) {
      if (inflight.current) throw new Error("Library write in progress");
      inflight.current = true;
      setSaving(true);
      try {
        return await library.save(input);
      } finally {
        inflight.current = false;
        setSaving(false);
      }
    },
  };
  return (
    <section className="atlas-discovery" aria-labelledby={id} data-discovery-day={day}>
      <header className="atlas-discovery__heading">
        <h2 id={id} className="focused-section-heading">
          <Compass size={21} strokeWidth={1.7} aria-hidden="true" />
          {t("discovery.title")}
        </h2>
        <DiscoveryClock onDay={setDate} />
      </header>
      {published.state !== "online" && published.state !== "loading" && (
        <div
          className="atlas-discovery__countdown"
          role={published.state === "error" ? "alert" : "status"}
        >
          {t(`discovery.availability.${published.state}`)}
          {published.state === "error" && (
            <Button variant="ghost" size="sm" onClick={() => setRetry((value) => value + 1)}>
              {t("dashboard.retry")}
            </Button>
          )}
        </div>
      )}
      {published.state === "loading" && (
        <div className="atlas-discovery__grid" aria-busy="true">
          {(["exam", "academic"] as const).map((tone) => (
            <DiscoveryCard
              key={tone}
              tone={tone}
              heading={t(tone === "exam" ? "discovery.questionTitle" : "discovery.expressionTitle")}
              intro={<span className="focused-goal__skeleton h-4 w-4/5" aria-hidden="true" />}
            >
              <div className="grid gap-3" aria-hidden="true">
                <span className="focused-goal__skeleton h-4 w-full" />
                <span className="focused-goal__skeleton h-4 w-3/4" />
              </div>
              <div className="h-20" aria-hidden="true" />
              <div className="h-11" aria-hidden="true" />
            </DiscoveryCard>
          ))}
        </div>
      )}
      {content && (
        <div className="atlas-discovery__grid">
          <DailyExam
            key={`${day}/${content.question.id}`}
            item={content.question}
            day={day}
            library={controls}
            answer={packageData ? discoveryAnswers(packageData, zone, library.owner) : undefined}
          />
          <DailyExpression
            key={`${day}/${content.expression.id}`}
            item={content.expression}
            library={controls}
          />
        </div>
      )}
    </section>
  );
}
