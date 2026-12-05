import { expect, test } from "bun:test";
import {
  hasAtlasTiers,
  hasStudyExamples,
  studyExampleGaps,
  studyExamples,
} from "../../../packages/shared/src/game-engine";
import { wordEntrySchema } from "../../../packages/shared/src/index";

const legacy = wordEntrySchema.parse({
  id: "legacy-study-spontaneous",
  word: "Spontaneous",
  meanings: ["kendiliğinden olan"],
  partOfSpeech: "Adjective",
  score: 94,
  createdAt: "2025-09-04T16:00:00Z",
  updatedAt: "2025-09-04T16:00:00Z",
  examples: [
    {
      sentence: "He made a spontaneous offer of help.",
      translation: "İçinden gelerek yardım teklif etti.",
    },
    {
      sentence: "Their spontaneous applause surprised the speaker.",
      translation: "Kendiliğinden başlayan alkışları konuşmacıyı şaşırttı.",
    },
    {
      sentence: "A spontaneous decision brought them to the coast.",
      translation: "Anlık bir karar onları kıyıya getirdi.",
    },
    {
      sentence: "The conversation led to a spontaneous rehearsal.",
      translation: "Sohbet, plansız bir provaya dönüştü.",
    },
    {
      sentence: "Researchers documented spontaneous reactions to the announcement.",
      translation: "Araştırmacılar duyuruya verilen kendiliğinden tepkileri belgeledi.",
    },
  ],
});

test("older translated examples are playable without invented tier or focus metadata", () => {
  expect(hasAtlasTiers(legacy.examples)).toBe(false);
  expect(hasStudyExamples(legacy)).toBe(true);
  expect(studyExamples(legacy)).toEqual(legacy.examples);
  expect(studyExampleGaps(legacy)).toEqual([]);
  expect(legacy.score).toBe(94);
});

test("missing translations, absent targets and duplicated examples do not count", () => {
  const [first, second, third, ...rest] = legacy.examples;
  const incomplete = {
    ...legacy,
    examples: [
      { ...first, translation: "  " },
      { ...second, sentence: "The applause surprised the speaker." },
      third,
      { ...third, sentence: third.sentence.toUpperCase().replaceAll(" ", "  ") },
      ...rest,
    ],
  };
  expect(studyExamples(incomplete)).toEqual([third, ...rest]);
  expect(hasStudyExamples(incomplete)).toBe(false);
  expect(studyExampleGaps(incomplete)).toEqual(["translation", "target", "insufficient"]);
  expect(studyExampleGaps({ ...legacy, examples: [] })).toEqual(["insufficient"]);
});
