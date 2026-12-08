/** Preserves translation names and existing i18next keys. */

import { trAccountAi } from "./tr/accountAi";
import { trCore } from "./tr/core";
import { trDashboard } from "./tr/dashboard";
import { trDiscovery } from "./tr/discovery";
import { trLearning } from "./tr/learning";
import { trVocabulary } from "./tr/vocabulary";

export const tr = {
  brand: trCore.brand,
  common: trCore.common,
  notifications: trCore.notifications,
  nav: trCore.nav,
  settings: trCore.settings,
  status: trCore.status,
  dashboard: trDashboard.dashboard,
  discovery: trDiscovery,
  goal: trDashboard.goal,
  streak: trDashboard.streak,
  companion: trDashboard.companion,
  wordStatus: trVocabulary.wordStatus,
  sentenceLookup: trVocabulary.sentenceLookup,
  taskIntro: trVocabulary.taskIntro,
  accountData: trAccountAi.accountData,
  chat: trAccountAi.chat,
  auth: trAccountAi.auth,
  library: trVocabulary.library,
  setup: trLearning.setup,
  game: trLearning.game,
} as const;
