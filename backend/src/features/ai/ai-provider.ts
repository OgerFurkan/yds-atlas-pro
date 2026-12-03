import { generateChatReply } from "./chat";
import { generateEnrichedWord, generateNamedWordsWithDictionary, generateWordList } from "./gemini";

export type AiProvider = {
  chat: typeof generateChatReply;
  enrich: typeof generateEnrichedWord;
  complete: typeof generateNamedWordsWithDictionary;
  suggest: typeof generateWordList;
};

export const geminiProvider: AiProvider = {
  chat: generateChatReply,
  enrich: generateEnrichedWord,
  complete: generateNamedWordsWithDictionary,
  suggest: generateWordList,
};
