import { useCallback, useState } from "react";
import { completedDays } from "@/shared/lib/daily-progress";
import { localDateKey } from "@/shared/lib/istanbul-date";
import { storageGeneration } from "@/shared/lib/storage-scope";

function milestone(date: string) {
  try {
    return completedDays()[date] === true;
  } catch {
    return null;
  }
}

// Observe the recorded change around an existing learning save or account refresh.
export function useGoalCelebration() {
  const [celebrationDay, setCelebrationDay] = useState<string | null>(null);
  const clearCelebration = useCallback(() => setCelebrationDay(null), []);
  const observeCompletion = useCallback(async <T>(operation: () => Promise<T>) => {
    const scope = storageGeneration();
    const day = localDateKey();
    const before = milestone(day);
    const result = await operation();
    const currentDay = localDateKey();
    if (scope === storageGeneration() && day === currentDay && before === false && milestone(day)) {
      setCelebrationDay(day);
    }
    return result;
  }, []);
  return { celebrationDay, clearCelebration, observeCompletion };
}
