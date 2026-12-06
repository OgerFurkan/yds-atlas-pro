import { expect, test } from "bun:test";
import { validExamples } from "../../../backend/src/features/ai/gemini-example-validation";
import { aiSuggestionToWordInput } from "../../../frontend/src/features/word-library/api/ai-word-api";
import { mergeDayStudyWord } from "../../../frontend/src/features/word-library/model/day-study-preparation";
import { aiWordSchema, wordEntrySchema } from "../../../packages/shared/src/index";

const existing = wordEntrySchema.parse({
  id: "own",
  word: "Evidence",
  meanings: ["kanıt"],
  partOfSpeech: "Noun",
  score: 37,
  usageNote: "Kişisel not",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  examples: [{ sentence: "Evidence matters.", translation: "Kanıt önemli." }],
});
const candidate = {
  word: "Evidence",
  partOfSpeech: "Noun",
  meanings: ["Kanıt"],
  examples: (["easy", "easy", "medium", "yds", "yds"] as const).map((difficulty, index) => ({
    difficulty,
    sentence: `Evidence supports report ${index}.`,
    translation: "Kanıt raporu destekliyor.",
    translationFocus: ["Kanıt"],
  })),
};
test("day preparation adds matching examples while preserving personal details", () => {
  const prepared = mergeDayStudyWord(existing, candidate);
  expect(prepared).toMatchObject({
    meanings: existing.meanings,
    score: 37,
    usageNote: existing.usageNote,
  });
  expect(prepared?.examples).toHaveLength(6);
  expect(prepared?.examples?.at(-1)).toEqual(existing.examples[0]);
});
test("day preparation rejects wrong words, senses, untiered data and mismatched sentences", () => {
  expect(mergeDayStudyWord(existing, { ...candidate, meanings: ["farklı anlam"] })).toBeNull();
  expect(mergeDayStudyWord(existing, { ...candidate, word: "Benefit" })).toBeNull();
  expect(mergeDayStudyWord(existing, { ...candidate, partOfSpeech: "Verb" })).toBeNull();
  expect(
    mergeDayStudyWord(existing, { ...candidate, examples: candidate.examples.slice(0, 4) }),
  ).toBeNull();
  const invalid = candidate.examples.map((example) => ({
    ...example,
    sentence: example.sentence.replace("Evidence", "Benefit"),
  }));
  expect(mergeDayStudyWord(existing, { ...candidate, examples: invalid })).toBeNull();
});

test("day preparation preserves valid AI inflections with or without explicit alternatives", () => {
  const word = wordEntrySchema.parse({
    ...existing,
    word: "Consolidate",
    meanings: ["birleştirmek"],
    partOfSpeech: "Verb",
    examples: [],
  });
  const examples = candidate.examples.map((example, index) => ({
    ...example,
    sentence: [
      "We consolidated the lists.",
      "She consolidates the notes.",
      "The team is consolidating the files.",
      "They consolidated the records before the audit.",
      "The report consolidates findings from several studies.",
    ][index],
    translation: [
      "Listeleri birleştirdik.",
      "Notları birleştirir.",
      "Ekip dosyaları birleştiriyor.",
      "Denetimden önce kayıtları birleştirdiler.",
      "Rapor çeşitli çalışmaların bulgularını birleştiriyor.",
    ][index],
    translationFocus: ["birleştir"],
  }));
  for (const alternatives of [[], ["consolidated", "consolidates", "consolidating"]]) {
    const suggestion = aiWordSchema.parse({
      word: word.word,
      meanings: word.meanings,
      partOfSpeech: word.partOfSpeech,
      usageNote: word.usageNote,
      cefr: "B2",
      examples,
      alternatives,
    });
    expect(validExamples(suggestion)).toBe(true);
    const input = aiSuggestionToWordInput(suggestion, "fixture");
    const result = mergeDayStudyWord(word, input);
    expect(result?.examples?.length).toBe(5);
    expect(result?.alternatives).toEqual(["consolidated", "consolidates", "consolidating"]);
    expect(result?.score).toBe(37);
  }
});

test("day preparation does not infer a target from another word or a substring", () => {
  const suggestion = aiWordSchema.parse({
    ...candidate,
    alternatives: [],
    usageNote: existing.usageNote,
    cefr: "B2",
    examples: candidate.examples.map((example) => ({
      ...example,
      sentence: example.sentence.replace("Evidence", "Unevidenced"),
    })),
  });
  const input = aiSuggestionToWordInput(suggestion, "fixture");
  expect(input.alternatives).toEqual([]);
  expect(mergeDayStudyWord(existing, input)).toBeNull();
  expect(mergeDayStudyWord(existing, { ...input, alternatives: ["Unevidenced"] })).toBeNull();
});
