import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type DiscoveryProvider,
  type DiscoveryTask,
  prepareDailyContent,
  prepareUpcomingDiscovery,
  selectDailyContent,
} from "../../../backend/src/features/discovery/daily-content";
import { localDiscoveryStore } from "../../../backend/src/features/discovery/local-discovery-store";
import { assertDiscoveryWindow } from "../../../backend/src/routes/discovery-routes";
import {
  academicExpressionSchema,
  createDiscoverySchedule,
  type DailyPublication,
  dailyQuestionSchema,
} from "../../../packages/shared/src/index";

const baseline = new URL("../../../frontend/src/features/dashboard/data/", import.meta.url);
const discoveryFor = createDiscoverySchedule(
  dailyQuestionSchema
    .array()
    .parse(await Bun.file(new URL("daily-questions.json", baseline)).json()),
  academicExpressionSchema
    .array()
    .parse(await Bun.file(new URL("academic-expressions.json", baseline)).json()),
);
const approval = {
  language: true,
  meaning: true,
  uniqueAnswer: true,
  distractors: true,
  suitable: true,
};
const now = () => Date.parse("2026-12-01T04:00:00Z");
const candidate = ({ day, version, level, kind }: DiscoveryTask): DailyPublication => {
  const edition = `${day}-v${version}`;
  return {
    id: `discovery-${edition}`,
    day,
    version,
    question: {
      id: `yds-${edition}`,
      level,
      prompt: "The committee asked for revisions to _____ the proposal.",
      choices: [
        { term: "strengthen", tr: "güçlendirmek" },
        { term: "depart", tr: "ayrılmak" },
        { term: "occur", tr: "meydana gelmek" },
        { term: "collapse", tr: "çökmek" },
      ],
      correct: 0,
      reason: {
        en: "Revisions can strengthen a proposal.",
        tr: "Düzenlemeler öneriyi güçlendirebilir.",
      },
      translation: "Komite öneriyi güçlendirmek için düzenleme istedi.",
    },
    expression: {
      id: `academic-${edition}`,
      kind,
      term: "build on prior findings",
      tr: "önceki bulgular üzerine inşa etmek",
      sentence: "The researchers build on prior findings.",
      translation: "Araştırmacılar önceki bulgular üzerine çalışır.",
      related: ["extend earlier work", "draw on prior research"],
      tip: {
        en: "Use when extending prior research.",
        tr: "Önceki çalışmayı genişletirken kullanılır.",
      },
    },
  };
};

test("mock scheduler publishes once, persists budgets, rejects invalid content and falls back by date", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-discovery-test-"));
  const store = localDiscoveryStore(dir);
  let calls = 0;
  const provider: DiscoveryProvider = {
    async generate(task) {
      calls++;
      return candidate(task);
    },
    async review() {
      return approval;
    },
  };
  const input = { day: "2026-12-02", version: 1, now, store, provider, enabled: true };
  const bundled = (date: string) => ({ day: date, ...discoveryFor(date) });
  try {
    const outcomes = await Promise.all([prepareDailyContent(input), prepareDailyContent(input)]);
    expect(outcomes.sort()).toEqual(["busy", "published"]);
    const first = await readFile(join(dir, `${input.day}.json`));
    expect(await prepareDailyContent({ ...input, store: localDiscoveryStore(dir) })).toBe(
      "existing",
    );
    expect(await prepareDailyContent({ ...input, version: 2 })).toBe("existing");
    expect(calls).toBe(1);
    expect(await readFile(join(dir, `${input.day}.json`))).toEqual(first);
    const published = await selectDailyContent(input.day, store, bundled);
    expect(published.source).toBe("scheduled");
    expect(published.content.day).toBe(input.day);
    expect(await prepareDailyContent({ ...input, day: "2026-12-03" })).toBe("invalid");
    const invalid = await prepareDailyContent({
      ...input,
      day: "2026-12-04",
      provider: {
        ...provider,
        async generate(task) {
          const item = candidate(task);
          item.question.choices[1] = item.question.choices[0];
          return item;
        },
      },
    });
    expect(invalid).toBe("invalid");
    expect(await selectDailyContent("2026-12-04", store, bundled)).toEqual({
      source: "pool",
      content: bundled("2026-12-04"),
    });
    const unsafe = await prepareDailyContent({
      ...input,
      day: "2026-12-05",
      provider: {
        async generate(task) {
          const item = candidate(task);
          item.expression.term = "distinct candidate";
          item.question.prompt = "The researchers sought to _____ the new evidence.";
          return item;
        },
        async review() {
          return { ...approval, uniqueAnswer: false };
        },
      },
    });
    expect(unsafe).toBe("invalid");
    let failures = 0;
    const failing = {
      ...input,
      day: "2026-12-06",
      provider: {
        ...provider,
        async generate() {
          failures++;
          throw new Error("unavailable");
        },
      },
    };
    expect(await prepareDailyContent(failing)).toBe("provider_error");
    expect(await prepareDailyContent({ ...failing, store: localDiscoveryStore(dir) })).toBe(
      "budget",
    );
    expect(failures).toBe(2);
    expect((await selectDailyContent(failing.day, store, bundled)).source).toBe("pool");
    expect(await prepareDailyContent({ ...input, enabled: false })).toBe("disabled");
    expect(await prepareDailyContent({ ...input, day: "2026-12-01" })).toBe("ineligible");
    expect(await prepareDailyContent({ ...input, day: "2026-12-09" })).toBe("ineligible");
    expect(
      await prepareDailyContent({
        ...input,
        day: "2026-12-02",
        now: () => Date.parse("2026-12-01T10:00:00Z"),
      }),
    ).toBe("ineligible");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("one background queue preloads the next seven dates and readers never call providers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-discovery-week-"));
  try {
    const store = localDiscoveryStore(dir);
    let calls = 0;
    const options = {
      version: 1,
      now,
      store,
      enabled: true,
      provider: {
        async generate(task: DiscoveryTask) {
          calls++;
          const item = candidate(task);
          const contexts = [
            "Coordinators must _____ the attendance figures before publishing the annual report.",
            "The conservation committee agreed to _____ the risks facing the estuary.",
            "Several independent reviewers sought to _____ the accuracy of the original measurements.",
            "A regional council intends to _____ the financial impact of seasonal disruption.",
            "Local volunteers helped _____ the source of the leak near the reservoir.",
            "The archivist will _____ the dates using records supplied by the library.",
            "Before restoring production, the engineers had to _____ which switch caused the fault.",
          ];
          item.question.prompt = contexts[calls - 1];
          item.expression.term += ` ${task.day}`;
          return item;
        },
        async review() {
          return approval;
        },
      },
    };
    const queue = await prepareUpcomingDiscovery(options);
    expect(queue.map(({ status }) => status)).toEqual(Array(7).fill("published"));
    expect(queue.at(0)?.day).toBe("2026-12-02");
    expect(queue.at(-1)?.day).toBe("2026-12-08");
    const reads = await Promise.all(
      Array.from({ length: 30 }, () => selectDailyContent("2026-12-02", store, discoveryFor)),
    );
    expect(new Set(reads.map((value) => JSON.stringify(value))).size).toBe(1);
    expect(reads[0].source).toBe("scheduled");
    expect(calls).toBe(7);
    expect(
      (await prepareUpcomingDiscovery(options)).every(({ status }) => status === "existing"),
    ).toBe(true);
    expect(calls).toBe(7);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("server permits only the civil day window for validated IANA zones", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  expect(() => assertDiscoveryWindow("2026-12-03", "Pacific/Kiritimati", now)).not.toThrow();
  expect(() => assertDiscoveryWindow("2026-12-03", "Etc/GMT+12", now)).toThrow();
  expect(() => assertDiscoveryWindow("2026-12-02", "Asia/Kathmandu", now)).not.toThrow();
  expect(() => assertDiscoveryWindow("2026-11-02", "Europe/Istanbul", now)).not.toThrow();
  expect(() => assertDiscoveryWindow("2026-11-01", "Europe/Istanbul", now)).toThrow();
  expect(() => assertDiscoveryWindow("2026-12-02", "nonsense/zone", now)).toThrow();
});

test("CAS rejection, failed commit and a different persisted document cannot report published", async () => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-discovery-cas-"));
  try {
    const provider: DiscoveryProvider = {
      async generate(task) {
        return candidate(task);
      },
      async review() {
        return approval;
      },
    };
    const base = { day: "2026-12-02", version: 1, provider, enabled: true, now };
    const store = localDiscoveryStore(dir);
    expect(
      await prepareDailyContent({
        ...base,
        store: {
          ...store,
          async publish() {
            return false;
          },
        },
      }),
    ).toBe("unconfirmed");
    expect(await store.read(base.day)).toBeNull();
    await expect(
      prepareDailyContent({
        ...base,
        store: {
          ...store,
          async publish() {
            throw new Error("Commit disconnected");
          },
        },
      }),
    ).rejects.toThrow("Commit disconnected");
    expect(await store.read(base.day)).toBeNull();
    await rm(dir, { recursive: true, force: true });
    expect(
      await prepareDailyContent({
        ...base,
        store: {
          ...store,
          async publish(publication) {
            return store.publish({
              ...publication,
              expression: { ...publication.expression, term: "different term" },
            });
          },
        },
      }),
    ).toBe("unconfirmed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
