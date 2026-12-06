/** Preserves translation names and existing i18next keys. */

import { enAccountAi } from "./en/accountAi";
import { enCore } from "./en/core";
import { enDashboard } from "./en/dashboard";
import { enDiscovery } from "./en/discovery";
import { enLearning } from "./en/learning";
import { enVocabulary } from "./en/vocabulary";

export const en = {
  brand: enCore.brand,
  common: enCore.common,
  notifications: enCore.notifications,
  nav: enCore.nav,
  settings: enCore.settings,
  status: enCore.status,
  dashboard: enDashboard.dashboard,
  discovery: enDiscovery,
  goal: enDashboard.goal,
  streak: enDashboard.streak,
  companion: enDashboard.companion,
  wordStatus: enVocabulary.wordStatus,
  sentenceLookup: enVocabulary.sentenceLookup,
  taskIntro: enVocabulary.taskIntro,
  accountData: enAccountAi.accountData,
  chat: enAccountAi.chat,
  auth: enAccountAi.auth,
  library: enVocabulary.library,
  setup: enLearning.setup,
  game: enLearning.game,
} as const;
