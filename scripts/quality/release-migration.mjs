import { requireEvidence as require, sha64 } from "./release-quality-evidence.mjs";

const version = (value) => typeof value === "string" && /^\d{14}$/.test(value);
const ledgerValid = (ledger) =>
  Array.isArray(ledger) &&
  ledger.length > 0 &&
  ledger.every((entry, index) => version(entry) && (index === 0 || entry > ledger[index - 1]));

function sameLedger(actual, expected, code) {
  require(ledgerValid(actual) &&
    actual.length === expected.length &&
    actual.every((entry, index) => entry === expected[index]), code);
}

export function checkMigrationReceipt(plan, receipt) {
  const { before, change } = plan.migration;
  require(change &&
    receipt?.version === change.version &&
    receipt.sqlSha256 === change.sqlSha256 &&
    receipt.catalogSha256 === change.postCatalogSha256 &&
    receipt.atomicLedger === true, "UNVERIFIED_MIGRATION_RECEIPT");
  sameLedger(receipt.ledger, [...before, change.version], "UNVERIFIED_MIGRATION_RECEIPT");
}

export function checkMigration(live, plan, migration, issueAt) {
  const { before, change } = plan.migration ?? {};
  require(ledgerValid(before), "INVALID_PLANNED_LEDGER");
  require(ledgerValid(live.ledger), "INVALID_LIVE_LEDGER");
  if (change === null) {
    sameLedger(live.ledger, before, "WRONG_MIGRATION_PREDECESSOR");
    return;
  }
  require(change &&
    version(change.version) &&
    change.version > before.at(-1) &&
    [change.sqlSha256, change.catalogSha256, change.postCatalogSha256].every(sha64) &&
    change.transactional === true, "INCOMPATIBLE_MIGRATION");
  sameLedger(
    live.ledger,
    migration ? [...before, change.version] : before,
    migration ? "WRONG_MIGRATION_LEDGER" : "WRONG_MIGRATION_PREDECESSOR",
  );
  const checks = live.migrationChecks;
  require(checks?.rehearsed === true &&
    checks.sqlSha256 === change.sqlSha256 &&
    checks.catalogSha256 === (migration ? change.postCatalogSha256 : change.catalogSha256) &&
    checks.atomicLedger === true &&
    checks.rlsAclPreserved === true &&
    checks.oldAndNewCompatible === true &&
    (migration
      ? issueAt(live.issuedAt) > issueAt(migration.issuedAt)
      : checks.activeSessions === 0), migration
    ? "STALE_OR_INCOMPATIBLE_MIGRATION_READBACK"
    : "INCOMPATIBLE_MIGRATION");
}
