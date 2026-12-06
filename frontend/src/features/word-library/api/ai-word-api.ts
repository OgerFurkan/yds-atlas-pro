import {
  type AiWordResponse,
  aiNamedWordsRequestSchema,
  aiWordListRequestSchema,
  aiWordListResponseSchema,
  aiWordRequestSchema,
  aiWordResponseSchema,
  type DictionarySource,
  headwordMatcher,
  type RequestedWordSense,
  wordInputSchema,
  wordKey,
} from "@yds-atlas/shared";
import { apiRequest } from "@/shared/api/api-client";
import { recordAiIssue } from "@/shared/lib/ai-issues";

export async function enrichWithGemini(word: string, signal?: AbortSignal) {
  const request = aiWordRequestSchema.parse({ word });
  try {
    return aiWordResponseSchema.parse(
      await apiRequest("/api/ai/words/enrich", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      }),
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    recordAiIssue(error);
    throw error;
  }
}
export async function completeWordsWithGemini(
  words: string[],
  signal?: AbortSignal,
  owner?: string,
  senses?: RequestedWordSense[],
) {
  const request = aiNamedWordsRequestSchema.parse({
    words,
    senses: senses?.length ? senses : undefined,
  });
  try {
    return aiWordListResponseSchema.parse(
      await apiRequest(
        "/api/ai/words/complete",
        {
          method: "POST",
          body: JSON.stringify(request),
          signal,
        },
        owner,
      ),
    );
  } catch (error) {
    if (!signal?.aborted) recordAiIssue(error);
    throw error;
  }
}
export async function suggestWordsWithGemini(
  count: number,
  exclude: string[],
  signal?: AbortSignal,
) {
  const request = aiWordListRequestSchema.parse({ count, exclude });
  try {
    return aiWordListResponseSchema.parse(
      await apiRequest("/api/ai/words/suggest", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      }),
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    recordAiIssue(error);
    throw error;
  }
}
export function aiSuggestionToWordInput(
  suggestion: AiWordResponse["suggestion"],
  model: string,
  dictionarySource?: DictionarySource,
) {
  const dictionarySentences = new Set(
    dictionarySource?.examples.map((example) => example.sentence.trim()) ?? [],
  );
  // Gemini can return valid inflected examples without listing those forms.
  // Keep only the evidenced forms that the learning engine can match exactly.
  const matchHeadword = headwordMatcher(suggestion);
  const alternatives = new Set(suggestion.alternatives);
  for (const { sentence } of suggestion.examples) {
    const match = matchHeadword(sentence);
    if (match && match.form !== "base") alternatives.add(wordKey(match.text));
  }
  return wordInputSchema.parse({
    ...suggestion,
    alternatives: [...alternatives],
    sourceUrl: dictionarySource?.sourceUrl,
    examples: suggestion.examples.map((example, index) => ({
      ...example,
      difficulty: example.difficulty ?? (["easy", "easy", "medium", "yds", "yds"] as const)[index],
      source:
        dictionarySource && dictionarySentences.has(example.sentence.trim())
          ? `DictionaryAPI.dev / Wiktionary (${dictionarySource.licenseName}): ${dictionarySource.sourceUrl}`
          : "Gemini · " + model,
    })),
  });
}
