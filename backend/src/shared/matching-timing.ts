type Phase =
  | "auth"
  | "live_session"
  | "assessment_read"
  | "assessment_write"
  | "transaction"
  | "http";

export class MatchingTiming {
  private readonly durations = new Map<Phase, number>();
  matching = false;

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
