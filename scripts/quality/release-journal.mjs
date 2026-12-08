import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { evidenceHash, verifyJournalReadback, verifyRelease } from "./release-policy.mjs";
import { requireEvidence as require } from "./release-quality-evidence.mjs";

export class ReleaseJournal {
  #database;

  constructor(path) {
    // The protected controller owns this path and the trust policy. This module never calls a provider.
    require(typeof path === "string" &&
      path !== ":memory:" &&
      path.length > 0, "DURABLE_JOURNAL_REQUIRED");
    const database = new DatabaseSync(path);
    try {
      database.exec(`
        PRAGMA busy_timeout=5000;
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS target_lock (
          target TEXT PRIMARY KEY, release_id TEXT NOT NULL, plan_hash TEXT NOT NULL, trust_hash TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS operation (
          id TEXT PRIMARY KEY, target TEXT NOT NULL, release_id TEXT NOT NULL, plan_hash TEXT NOT NULL, trust_hash TEXT NOT NULL,
          name TEXT NOT NULL, state TEXT NOT NULL CHECK (state IN ('reserved', 'inflight', 'completed')),
          reserved_at INTEGER NOT NULL, dispatched_at INTEGER, readback_hash TEXT, expected_sha TEXT,
          UNIQUE (target, release_id, name), UNIQUE (target, plan_hash, name)
        ) STRICT;
      `);
    } catch (error) {
      database.close();
      throw error;
    }
    this.#database = database;
  }

  close() {
    this.#database.close();
  }

  #atomic(work) {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.#database.exec("COMMIT");
      return result;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #verifyHistory(bundle, validation) {
    for (const item of bundle.transitions ?? []) {
      const { operationId, operation } = item.payload;
      const row = this.#database
        .prepare(
          "SELECT * FROM operation WHERE id = ? AND target = ? AND plan_hash = ? AND name = ?",
        )
        .get(operationId, validation.target, validation.planSha256, operation);
      require(row?.state === "completed" &&
        row.readback_hash === evidenceHash(item.payload), "UNRECONCILED_JOURNAL_HISTORY");
    }
  }

  reserve(bundle, context) {
    return this.#atomic(() => {
      const validation = verifyRelease(bundle, context);
      const { target, releaseId, planSha256, operation } = validation;
      const trustHash = evidenceHash(context.trust);
      const lock = this.#database.prepare("SELECT * FROM target_lock WHERE target = ?").get(target);
      require(!lock ||
        (lock.plan_hash === planSha256 && lock.release_id === releaseId), "TARGET_RELEASE_LOCKED");
      require(!lock || lock.trust_hash === trustHash, "JOURNAL_TRUST_POLICY_MISMATCH");
      require(!this.#database
        .prepare("SELECT 1 FROM operation WHERE target = ? AND release_id = ? AND plan_hash <> ?")
        .get(target, releaseId, planSha256), "RELEASE_ID_ALREADY_BOUND");
      require(!this.#database
        .prepare("SELECT 1 FROM operation WHERE target = ? AND release_id = ? AND name = ?")
        .get(target, releaseId, operation), "OPERATION_ALREADY_RESERVED");
      this.#verifyHistory(bundle, validation);
      if (!lock)
        this.#database
          .prepare("INSERT INTO target_lock VALUES (?, ?, ?, ?)")
          .run(target, releaseId, planSha256, trustHash);

      const operationId = randomUUID();
      // An observation reservation also binds the previously verified observation payload.
      const expected = operation === "observe" ? evidenceHash(bundle.observation.payload) : null;
      this.#database
        .prepare(`
        INSERT INTO operation (id, target, release_id, plan_hash, trust_hash, name, state, reserved_at, expected_sha)
        VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?, ?)
      `)
        .run(
          operationId,
          target,
          releaseId,
          planSha256,
          trustHash,
          operation,
          Date.parse(validation.at),
          expected,
        );
      return { operationId, state: "reserved", authorization: "NONE" };
    });
  }

  consume(operationId, bundle, context) {
    return this.#atomic(() => {
      const validation = verifyRelease(bundle, context);
      this.#verifyHistory(bundle, validation);
      const { target, releaseId, planSha256, operation } = validation;
      const row = this.#database.prepare("SELECT * FROM operation WHERE id = ?").get(operationId);
      require(!row ||
        row.trust_hash === evidenceHash(context.trust), "JOURNAL_TRUST_POLICY_MISMATCH");
      const dispatchedAt = Date.parse(validation.at);
      require(row?.target === target &&
        row.release_id === releaseId &&
        row.plan_hash === planSha256 &&
        row.name === operation &&
        row.state === "reserved" &&
        dispatchedAt >= row.reserved_at &&
        (operation !== "observe" ||
          row.expected_sha ===
            evidenceHash(bundle.observation.payload)), "OPERATION_NOT_CONSUMABLE");
      const changed = this.#database
        .prepare(`
        UPDATE operation SET state = 'inflight', dispatched_at = ? WHERE id = ? AND state = 'reserved'
      `)
        .run(dispatchedAt, operationId);
      require(changed.changes === 1, "OPERATION_NOT_CONSUMABLE");
      return { operationId, state: "inflight", authorization: "LOCAL_JOURNAL_ONLY" };
    });
  }

  reconcile(operationId, plan, readback, { trust, now = Date.now() }) {
    return this.#atomic(() => {
      const row = this.#database.prepare("SELECT * FROM operation WHERE id = ?").get(operationId);
      require(row && row.state !== "reserved", "OPERATION_NOT_DISPATCHED");
      require(row.trust_hash === evidenceHash(trust), "JOURNAL_TRUST_POLICY_MISMATCH");
      const readbackHash = verifyJournalReadback(
        plan,
        readback,
        {
          target: row.target,
          operation: row.name,
          operationId,
          planSha256: row.plan_hash,
          dispatchedAt: row.dispatched_at,
          observationSha256: row.expected_sha,
        },
        trust,
        now,
      );
      if (row.state === "completed") {
        require(row.readback_hash === readbackHash, "CONFLICTING_OPERATION_READBACK");
        return { state: "completed", reconciled: false };
      }
      this.#database
        .prepare("UPDATE operation SET state = 'completed', readback_hash = ? WHERE id = ?")
        .run(readbackHash, operationId);
      if (row.name === "observe")
        this.#database
          .prepare("DELETE FROM target_lock WHERE target = ? AND plan_hash = ?")
          .run(row.target, row.plan_hash);
      return { state: "completed", reconciled: true };
    });
  }
}
