import type { LessonDictionaryContext } from "@yds-atlas/shared";
import { z } from "zod";
import { apiRequest } from "@/shared/api/api-client";

/** Open licensed Wiktionary fallback; no AI, quota or database mutations. */
export const openTurkishDictionarySchema = z
  .object({
    status: z.enum(["ready", "choices", "missing"]),
    word: z.string().min(1).max(45),
    entries: z
      .array(
        z
          .object({
            partOfSpeech: z.string().min(1).max(35),
            meanings: z.array(z.string().min(1).max(85)).min(1).max(8),
          })
          .strict(),
      )
      .max(8),
    // Keep this in sync with the backend PublicTurkishResult provider union.
    source: z
      .object({
        provider: z.enum(["FreeDictionaryAPI.com / Wiktionary", "Wiktapi / Turkish Wiktionary"]),
        url: z.url({ protocol: /^https$/, hostname: /^(en|tr)\.wiktionary\.org$/ }),
        license: z.literal("CC BY-SA 4.0"),
        licenseUrl: z.literal("https://creativecommons.org/licenses/by-sa/4.0/"),
      })
      .strict()
      .optional(),
  })
  .strict();
export type OpenTurkishDictionary = z.infer<typeof openTurkishDictionarySchema>;
export async function lookupOpenTurkishDictionary(
  word: string,
  userId: string,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ word });
  return openTurkishDictionarySchema.parse(
    await apiRequest<unknown>(
      "/api/dictionary/turkish?" + query.toString(),
      { method: "GET", signal, cache: "no-store" },
      userId,
    ),
  );
}

export type LessonContextLookup = (
  word: string,
  signal: AbortSignal,
) => Promise<OpenTurkishDictionary>;
export async function lookupLessonTurkish(
  input: LessonDictionaryContext,
  userId: string,
  signal: AbortSignal,
) {
  return openTurkishDictionarySchema.parse(
    await apiRequest<unknown>(
      "/api/dictionary/turkish/context",
      { method: "POST", body: JSON.stringify(input), signal, cache: "no-store" },
      userId,
    ),
  );
}
