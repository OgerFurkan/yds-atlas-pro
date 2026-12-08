type Phase =
  | "auth"
  | "live_session"
  | "assessment_read"
  | "assessment_lock"
  | "start_words"
  | "start_plan"
  | "start_lock"
  | "result_read"
  | "result_store_and_score"
  | "completion_conflict_check"
  | "assessment_write"
  | "transaction"
  | "http";

export class MatchingTiming {
  private readonly durations = new Map<Phase, number>();

  record(phase: Phase, started: number) {
    this.durations.set(phase, (this.durations.get(phase) ?? 0) + performance.now() - started);
  }

  async measure<T>(phase: Phase, action: () => PromiseLike<T>) {
    const started = performance.now();
    try {
      return await action();
    } finally {
      this.record(phase, started);
    }
  }

  header() {
    return Array.from(
      this.durations,
      ([phase, duration]) => `${phase};dur=${duration.toFixed(2)}`,
    ).join(", ");
  }
}

export function measureAssessment<T>(
  timing: MatchingTiming | undefined,
  phase: Phase,
  action: () => PromiseLike<T>,
) {
  return timing ? timing.measure(phase, action) : action();
}
