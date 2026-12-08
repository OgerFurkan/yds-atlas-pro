import {
  type AcademicExpression,
  type DailyPublication,
  type DailyQuestion,
  dailyPublicationSchema,
  discoveryDate,
  discoveryIndex,
  spacedDiscovery,
  wordKey,
} from "@yds-atlas/shared";

type Kind = AcademicExpression["kind"];
const kinds: readonly [Kind, number][] = [
  ["verbPhrase", 16],
  ["prepositionalPhrase", 6],
  ["adverbial", 4],
  ["phrasalVerb", 2],
  ["nounPhrase", 1],
  ["connector", 1],
];
const expressionSlots = spacedDiscovery(
  kinds.flatMap(([kind, count]) => Array<Kind>(count).fill(kind)),
  (kind) => kind,
);

export interface DiscoveryStore {
  read(day: string): Promise<DailyPublication | null>;
  recent(day: string): Promise<DailyPublication[]>;
  reserveAttempt(day: string, limit: number): Promise<boolean>;
  publish(publication: DailyPublication): Promise<boolean>;
  exclusive<T>(operation: () => Promise<T>, day: string, version: number): Promise<T | "busy">;
}

export type DiscoveryTask = {
  day: string;
  version: number;
  level: DailyQuestion["level"];
  kind: Kind;
  previous: { prompts: string[]; expressions: string[] };
  signal: AbortSignal;
  budget: { generateTokens: number; reviewTokens: number };
};

export type EditorialApproval = {
  language: boolean;
  meaning: boolean;
  uniqueAnswer: boolean;
  distractors: boolean;
  suitable: boolean;
};

export type DiscoveryProvider = {
  generate(task: DiscoveryTask): Promise<unknown>;
  review(publication: DailyPublication, signal: AbortSignal): Promise<EditorialApproval>;
};

export type ProductionResult =
  | "published"
  | "existing"
  | "invalid"
  | "provider_error"
  | "budget"
  | "disabled"
  | "ineligible"
  | "unconfirmed"
  | "busy";

const dayMs = 86_400_000;
const maxAttempts = 2;
const budget = { generateTokens: 2048, reviewTokens: 512 } as const;
const maximumDocumentBytes = 12_288;
const approvalChecks = ["language", "meaning", "uniqueAnswer", "distractors", "suitable"] as const;

async function beforeDeadline<T>(signal: AbortSignal, operation: () => Promise<T>) {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      abort = () => reject(new Error("Discovery provider deadline"));
      signal.addEventListener("abort", abort, { once: true });
    });
    return await Promise.race([Promise.resolve().then(operation), deadline]);
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
  }
}

function furthestCivilDay(now: number) {
  return new Date(now + 14 * 3_600_000).toISOString().slice(0, 10);
}

function allowedFutureDay(day: string, now: number) {
  if (!discoveryDate.safeParse(day).success) return false;
  const firstZoneDay = furthestCivilDay(now);
  const difference = Date.parse(`${day}T00:00:00Z`) - Date.parse(`${firstZoneDay}T00:00:00Z`);
  return difference > 0 && difference <= 7 * dayMs;
}

function duplicate(publication: DailyPublication, recent: readonly DailyPublication[]) {
  const { prompt } = publication.question;
  const { term } = publication.expression;
  const words = (text: string) => new Set(wordKey(text).match(/[a-z]+/gu) ?? []);
  const tokens = words(prompt);
  return recent.some((item) => {
    if (wordKey(item.expression.term) === wordKey(term)) return true;
    const candidate = words(item.question.prompt);
    const shared = [...tokens].filter((value) => candidate.has(value)).length;
    const union = tokens.size + candidate.size - shared;
    return (
      wordKey(item.question.prompt) === wordKey(prompt) || (union > 0 && shared / union >= 0.85)
    );
  });
}

export async function prepareDailyContent({
  day,
  version,
  store,
  provider,
  enabled,
  now = Date.now,
}: {
  day: string;
  version: number;
  store: DiscoveryStore;
  provider: DiscoveryProvider;
  enabled: boolean;
  now?: () => number;
}): Promise<ProductionResult> {
  if (!enabled) return "disabled";
  if (!Number.isInteger(version) || version < 1 || version > 99 || !allowedFutureDay(day, now()))
    return "ineligible";
  if (await store.read(day)) return "existing";
  return store.exclusive(
    async () => {
      if (await store.read(day)) return "existing";
      const recent = await store.recent(day);
      const slot = discoveryIndex(day, 30);
      const level = slot % 5 === 2 ? "C1" : "B2";
      const kind = expressionSlots[slot];
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (!(await store.reserveAttempt(day, maxAttempts))) return "budget";
        const signal = AbortSignal.timeout(8000);
        const task: DiscoveryTask = {
          day,
          version,
          signal,
          budget,
          level,
          kind,
          previous: {
            prompts: recent.map(({ question }) => question.prompt),
            expressions: recent.map(({ expression }) => expression.term),
          },
        };
        let output: unknown;
        try {
          output = await beforeDeadline(signal, () => provider.generate(task));
        } catch {
          if (signal.aborted || attempt + 1 >= maxAttempts) return "provider_error";
          await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 250));
          continue;
        }
        const parsed = dailyPublicationSchema.safeParse(output);
        if (
          parsed.success &&
          new TextEncoder().encode(JSON.stringify(parsed.data)).length > maximumDocumentBytes
        )
          return "invalid";
        if (
          !parsed.success ||
          parsed.data.day !== day ||
          parsed.data.version !== version ||
          parsed.data.question.level !== level ||
          parsed.data.expression.kind !== kind ||
          duplicate(parsed.data, recent)
        )
          return "invalid";
        let approval: EditorialApproval;
        try {
          approval = await beforeDeadline(signal, () => provider.review(parsed.data, signal));
        } catch {
          return "provider_error";
        }
        if (signal.aborted || !approvalChecks.every((check) => approval?.[check] === true))
          return "invalid";
        if (!allowedFutureDay(day, now())) return "ineligible";
        if (!(await store.publish(parsed.data))) return "unconfirmed";
        const persisted = await store.read(day);
        return persisted && JSON.stringify(persisted) === JSON.stringify(parsed.data)
          ? "published"
          : "unconfirmed";
      }
      return "budget";
    },
    day,
    version,
  );
}

export async function prepareUpcomingDiscovery(
  options: Omit<Parameters<typeof prepareDailyContent>[0], "day">,
) {
  const first = Date.parse(`${furthestCivilDay((options.now ?? Date.now)())}T00:00:00Z`);
  const results: { day: string; status: ProductionResult }[] = [];
  for (let offset = 1; offset <= 7; offset++) {
    const day = new Date(first + offset * dayMs).toISOString().slice(0, 10);
    results.push({ day, status: await prepareDailyContent({ ...options, day }) });
  }
  return results;
}

export async function selectDailyContent<T>(
  day: string,
  store: Pick<DiscoveryStore, "read">,
  fallback: (day: string) => T,
): Promise<{ source: "scheduled"; content: DailyPublication } | { source: "pool"; content: T }> {
  const publication = await store.read(discoveryDate.parse(day));
  return publication
    ? { source: "scheduled", content: publication }
    : { source: "pool", content: fallback(day) };
}
