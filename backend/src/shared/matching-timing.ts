import type { SQL } from "bun";

type Phase = "auth" | "live_session" | "pool" | "begin" | "row_lock" | "sql" | "commit" | "http";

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

export async function matchingTransaction<T>(
  db: SQL,
  run: (tx: SQL) => Promise<T>,
  timing?: MatchingTiming,
): Promise<T> {
  if (!timing) return db.begin(run);
  const connection = await timing.measure("pool", () => db.reserve());
  try {
    const begin = performance.now();
    let committing: number | undefined;
    const result = await connection.begin(async (tx) => {
      timing.record("begin", begin);
      const result = await run(tx);
      committing = performance.now();
      return result;
    });
    if (committing !== undefined) timing.record("commit", committing);
    return result;
  } finally {
    await connection.release();
  }
}
