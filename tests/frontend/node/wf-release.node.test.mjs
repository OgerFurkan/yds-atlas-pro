import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { checkedSource } from "../../../scripts/quality/checked-source.mjs";
import { workflowIssues } from "../../../scripts/quality/engineering-policy.mjs";
import {
  baseline,
  checkRegistryCases,
  checkTestDiff,
  executedMappings,
  flowPreflight,
  impact,
  qualityMinimum,
} from "../../../scripts/quality/flow-policy.mjs";
import { ReleaseJournal } from "../../../scripts/quality/release-journal.mjs";
import {
  binding,
  evidenceBytes,
  evidenceHash,
  verifyRelease,
} from "../../../scripts/quality/release-policy.mjs";

const commit = "a".repeat(40);
const tree = "b".repeat(40);
const lock = "c".repeat(64);
const hash = "d".repeat(64);
const checkedBase = "e".repeat(40);
const now = Date.parse("2026-12-08T10:00:00Z");
const time = (offset) => new Date(now + offset).toISOString();

function fixture() {
  const policies = {
    plan: "release-reviewer",
    scope: "source-verifier",
    artifact: "artifact-verifier",
    approval: "product-owner",
    preflight: "platform-verifier",
    ci: "ci-verifier",
    services: "service-verifier",
    advisory: "security-verifier",
    staging: "service-verifier",
    build: "platform-verifier",
    transition: "platform-verifier",
    observation: "platform-verifier",
  };
  const keys = new Map(
    [...new Set(Object.values(policies))].map((role) => [role, generateKeyPairSync("ed25519")]),
  );
  const trust = Object.fromEntries(
    [...keys].map(([role, key]) => [
      role,
      {
        role,
        key: key.publicKey.export({ format: "pem", type: "spki" }),
      },
    ]),
  );
  function signed(type, payload) {
    const issuer = policies[type];
    const envelope = { type, issuer, payload: { issuedAt: time(-1000), ...payload } };
    return {
      ...envelope,
      signature: sign(null, evidenceBytes(envelope), keys.get(issuer).privateKey).toString(
        "base64url",
      ),
    };
  }
  const expectedCases = Object.fromEntries(Object.keys(qualityMinimum).map((name) => [name, []]));
  Object.assign(expectedCases, {
    "bun-tests": ["F02.02@default"],
    "cloud-browser": ["F03.02@desktop", "F03.02@mobile", "F03.02@tablet"],
    "real-services": ["F02.01@default"],
  });
  const contract = {
    base: checkedBase,
    baseTree: baseline,
    registrySha256: hash,
    inventorySha256: hash,
    diffSha256: hash,
    impact: { risk: "R3", conservative: true, ids: ["F02"], gates: ["real-services"] },
    expectedCases,
    executionFloors: Object.fromEntries(
      Object.entries(expectedCases).map(([name, cases]) => [name, cases.length]),
    ),
  };
  const assessment = { ...contract, candidate: commit, tree, lock, sourceFingerprint: hash };
  const plan = signed("plan", {
    repository: "OgerFurkan/yds-atlas-pro",
    target: "prod",
    environment: binding.prod,
    commit,
    tree,
    lock,
    sourceFingerprint: hash,
    baseline,
    releaseId: "wf-synthetic-acceptance",
    risk: "R3",
    assessmentSha256: evidenceHash(assessment),
    migration: { before: ["20261207120000"], change: null },
  });
  const pin = { planSha256: evidenceHash(plan.payload), target: "prod", commit };
  const report = {
    version: 2,
    startedAt: time(-7000),
    finishedAt: time(-1500),
    flow: { contract },
    profile: "local",
    status: "PASS",
    clean: true,
    commit,
    tree,
    lockSha256: lock,
    fingerprint: hash,
    checkedBase,
    checkedHead: commit,
    sourceContext: "pull_request",
    ciRun: { id: 1, attempt: 1 },
    steps: [
      "runtime",
      "flow-preflight",
      "repository-audit",
      "diff-check",
      "typecheck-frontend",
      "typecheck-backend",
      "lint",
      "bun-tests",
      "pglite",
      "node-tests",
      "recovery-contracts",
      "guest-build",
      "cloud-build",
      "guest-browser-discovery",
      "guest-browser",
      "cloud-browser-discovery",
      "cloud-browser",
      "cold-dev-discovery",
      "cold-dev",
      "fixtures-discovery",
      "fixtures",
      "biome-repository",
      "ci-browser-install",
    ].map((name) => ({
      name,
      status: "PASS",
      code: 0,
      executed: qualityMinimum[name] ?? 0,
      ...(name in expectedCases && { caseExecutions: expectedCases[name] }),
      ...(name.endsWith("-build") && { artifact: { files: 4, sha256: hash } }),
    })),
  };
  const serviceReport = {
    ...report,
    profile: "services",
    steps: [
      ...report.steps.filter((row) =>
        ["runtime", "flow-preflight", "repository-audit", "diff-check"].includes(row.name),
      ),
      { name: "real-browser-build", status: "PASS", code: 0, artifact: { files: 4, sha256: hash } },
      {
        name: "real-services",
        status: "PASS",
        code: 0,
        executed: 2,
        cleanupVerified: true,
        caseExecutions: expectedCases["real-services"],
        fixtureImageIds: [hash, lock, "e".repeat(64)],
      },
    ],
  };
  const bundle = {
    plan,
    scope: signed("scope", { ...pin, assessment }),
    artifact: signed("artifact", {
      ...pin,
      repository: plan.payload.repository,
      runId: 1,
      attempt: 1,
      checkedCommit: commit,
      checkedTree: tree,
      artifactId: 29,
      artifactSha256: hash,
      reportSha256: evidenceHash(report),
    }),
    approval: signed("approval", {
      ...pin,
      operations: ["backend", "frontend", "observe"],
      expiresAt: time(3600_000),
      maxCostTRY: 0,
    }),
    preflight: signed("preflight", {
      ...pin,
      environment: binding.prod,
      protectedBranch: true,
      ciRequired: true,
      renderAutoDeploy: false,
      vercelAutoDeploy: false,
      providerIdentityVerified: true,
      freeBudgetVerified: true,
      pendingConfiguration: false,
      costTRY: 0,
      protectedBase: checkedBase,
      ledger: ["20261207120000"],
      rollback: {
        commit: baseline,
        frontendId: "previous-web",
        backendId: "previous-api",
        pendingJournalCompatible: true,
        schemaCompatible: true,
        securityPreserved: true,
        mode: "application-only",
      },
    }),
    ci: signed("ci", {
      ...pin,
      repository: plan.payload.repository,
      workflow: ".github/workflows/saas-quality.yml",
      requiredJob: "test",
      runId: 1,
      attempt: 1,
      conclusion: "success",
      requiredJobConclusion: "success",
      head: commit,
      headTree: tree,
      checkedCommit: commit,
      checkedTree: tree,
      checkedBase,
      report,
      reportSha256: evidenceHash(report),
      artifactSha256: hash,
    }),
    services: signed("services", {
      ...pin,
      fixture: "disposable-auth-postgrest-postgresql",
      report: serviceReport,
      reportSha256: evidenceHash(serviceReport),
    }),
    advisory: signed("advisory", {
      ...pin,
      status: "PASS",
      lock,
      high: 0,
      critical: 0,
      packages: 150,
    }),
    staging: signed("staging", {
      ...pin,
      actualTarget: "staging",
      environment: binding.staging,
      frontendCommit: commit,
      backendCommit: commit,
      status: "PASS",
      ownerAcceptance: true,
      cleanupVerified: true,
    }),
  };
  function update(key, change) {
    bundle[key] = signed(key, { ...bundle[key].payload, ...change });
  }
  function mutateReport(key, change) {
    const copy = structuredClone(bundle[key].payload.report);
    change(copy);
    update(key, { report: copy, reportSha256: evidenceHash(copy) });
    if (key === "ci") update("artifact", { reportSha256: evidenceHash(copy) });
  }
  const authorize = (operation = "backend", target = "prod") =>
    verifyRelease(bundle, { trust, now, target, operation });
  return { bundle, pin, signed, update, mutateReport, authorize, trust };
}

test("valid exact rollout requires ordered independent evidence and closure readback", () => {
  const { authorize, bundle, pin, signed } = fixture();
  assert.equal(authorize().status, "PASS");
  const transition = (operation) =>
    signed("transition", {
      ...pin,
      operation,
      operationId: operation === "backend" ? operationId : "5a6536d8-dfb8-4060-a05b-800cab15b6f0",
      deploymentId: operation === "backend" ? "exact-api" : "exact-web",
      issuedAt: time(operation === "backend" ? -700 : -500),
      ready: true,
      tree,
      status: "PASS",
      environment: binding.prod,
      receiptSha256: hash,
    });
  bundle.transitions = [transition("backend")];
  bundle.build = signed("build", {
    ...pin,
    tree,
    targetType: "production",
    renderService: binding.prod.render,
    vercelProject: binding.prod.vercel,
    database: binding.prod.database,
    backendReady: true,
    assetSha256: hash,
    backendImageSha256: hash,
    frontendDeploymentId: "exact-web",
    backendDeploymentId: "exact-api",
  });
  assert.equal(authorize("frontend").status, "PASS");
  bundle.transitions.push(transition("frontend"));
  bundle.observation = signed("observation", {
    ...pin,
    ...binding.prod,
    frontendId: "exact-web",
    backendId: "exact-api",
    issuedAt: time(-250),
    assetSha256: hash,
    tls: true,
    health: 200,
    ready: 200,
    unauthenticated: 401,
    wrongOriginDenied: true,
    samples: 3,
    windowSeconds: 25,
    http5xx: 0,
    criticalErrors: 0,
    cleanupVerified: true,
  });
  assert.equal(authorize("observe").status, "PASS");
  bundle.observation = signed("observation", { ...bundle.observation.payload, http5xx: 1 });
  assert.throws(() => authorize("observe"), /POST_RELEASE_CHECK_FAILED/);
});

test("wrong environment is blocked even with a valid signature", () => {
  const { authorize, update } = fixture();
  assert.throws(() => authorize("backend", "staging"), /WRONG_ENVIRONMENT/);
  update("preflight", { environment: binding.staging });
  assert.throws(() => authorize(), /UNSAFE_HOSTED_PREFLIGHT/);
});

test("forged evidence fails signature verification before any release", () => {
  const { authorize, bundle } = fixture();
  bundle.ci.payload.report.steps[0].ms = 30;
  assert.throws(() => authorize(), /FORGED_EVIDENCE/);
});

test("wrong commit and checked merge tree are rejected independently", () => {
  const { authorize, update } = fixture();
  update("approval", { commit: "f".repeat(40) });
  assert.throws(() => authorize(), /WRONG_CANDIDATE/);
  const ci = fixture();
  ci.update("ci", { checkedTree: "f".repeat(40) });
  assert.throws(() => ci.authorize(), /UNVERIFIED_CI_EVIDENCE/);
});

test("stale proof and expired or unauthorized operations fail closed", () => {
  const a = fixture();
  a.update("ci", { issuedAt: time(-80 * 3600_000) });
  assert.throws(() => a.authorize(), /STALE_EVIDENCE/);
  const b = fixture();
  b.update("approval", { expiresAt: time(-500) });
  assert.throws(() => b.authorize(), /INVALID_RELEASE_APPROVAL/);
  assert.throws(() => fixture().authorize("rollback"), /UNAUTHORIZED_OPERATION/);
  assert.throws(() => fixture().authorize("frontend"), /WRONG_ROLLOUT_ORDER/);
});

test("failed, skipped, canceled and missing required test gates are rejected", () => {
  for (const status of ["FAIL", "SKIP", "CANCELED", "NOT_RUN", "BLOCKED"]) {
    const { authorize, mutateReport } = fixture();
    mutateReport("ci", (report) => {
      report.steps.find((row) => row.name === "cloud-browser").status = status;
    });
    assert.throws(() => authorize(), /FAILED_OR_SKIPPED_GATE/);
  }
  const missing = fixture();
  missing.mutateReport("ci", (report) => {
    report.steps.pop();
  });
  assert.throws(() => missing.authorize(), /MISSING_REQUIRED_GATE/);
  const count = fixture();
  count.mutateReport("ci", (report) => {
    report.steps.find((row) => row.name === "bun-tests").executed--;
  });
  assert.throws(() => count.authorize(), /MISSING_TEST_EXECUTION/);
});

test("unsafe migration predecessor or incompatible live-session rules fail closed", () => {
  const a = fixture();
  a.update("preflight", { ledger: ["20261206010000"] });
  assert.throws(() => a.authorize(), /WRONG_MIGRATION_PREDECESSOR/);
  const b = fixture();
  b.update("plan", {
    migration: {
      before: ["20261207120000"],
      change: {
        version: "20261208120000",
        sqlSha256: hash,
        catalogSha256: hash,
        postCatalogSha256,
        transactional: true,
      },
    },
  });
  const pin = { planSha256: evidenceHash(b.bundle.plan.payload) };
  b.update("approval", { ...pin, operations: ["migration"] });
  b.update("preflight", {
    ...pin,
    migrationChecks: {
      rehearsed: true,
      sqlSha256: hash,
      catalogSha256: hash,
      atomicLedger: true,
      activeSessions: 1,
      rlsAclPreserved: true,
      oldAndNewCompatible: false,
    },
  });
  assert.throws(() => b.authorize("migration"), /INCOMPATIBLE_MIGRATION/);
});

test("missing cleanup, incorrect quota, or unsafe provider wiring block release", () => {
  const a = fixture();
  a.mutateReport("services", (report) => {
    report.steps.at(-1).cleanupVerified = false;
  });
  assert.throws(() => a.authorize(), /FAILED_CLEANUP/);
  const b = fixture();
  b.update("preflight", { freeBudgetVerified: false });
  assert.throws(() => b.authorize(), /UNSAFE_HOSTED_PREFLIGHT/);
  const c = fixture();
  c.update("preflight", { vercelAutoDeploy: true });
  assert.throws(() => c.authorize(), /UNSAFE_HOSTED_PREFLIGHT/);
});

test("source removal and new skipped cases are detected against the prior inventory", () => {
  const file = "tests/backend/authority.test.ts";
  const old = new Map([[file, 'test("owner", () => {}); test("expiry", () => {});']]);
  assert.throws(() => checkTestDiff(old, new Map()), /Required test deleted/);
  assert.throws(
    () => checkTestDiff(old, new Map([[file, 'test("owner", () => {});']])),
    /Required test case removed/,
  );
  assert.throws(
    () =>
      checkTestDiff(
        old,
        new Map([[file, 'test.skip("owner", () => {}); test("expiry", () => {});']]),
      ),
    /New skipped/,
  );
});

test("impact expands transitive dependencies and fails safe for unclassified runtime", () => {
  const flows = [
    {
      id: "F01",
      paths: ["frontend/src/features/example/"],
      risk: "R1",
      dependsOn: [],
      tests: [{ gate: "guest-browser" }],
    },
    {
      id: "F02",
      paths: ["backend/src/features/example/"],
      risk: "R2",
      dependsOn: ["F01"],
      tests: [{ gate: "real-services" }],
    },
  ];
  assert.deepEqual(impact(flows, ["frontend/src/features/example/index.ts"]).ids, ["F01", "F02"]);
  assert.equal(impact(flows, ["new/runtime/path.ts"]).conservative, true);
  assert.deepEqual(impact(flows, ["docs/note.md"]).ids, []);
});

test("checked PR ancestry binds merge head and protected base and rejects alternate triggers", () => {
  const repo = { full_name: "OgerFurkan/yds-atlas-pro" };
  const ctx = {
    GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: repo.full_name,
    GITHUB_SHA: commit,
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_RUN_ID: "1",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_REF: "refs/pull/33/merge",
  };
  const event = {
    repository: repo,
    number: 33,
    pull_request: { base: { sha: checkedBase, ref: "main", repo }, head: { sha: baseline } },
  };
  const info = { clean: true, commit, tree };
  const git = (op) => (op === "show" ? checkedBase + " " + baseline : tree);
  assert.equal(checkedSource(info, git, ctx, () => event).head, baseline);
  assert.throws(
    () =>
      checkedSource(
        info,
        () => "wrong tree",
        ctx,
        () => event,
      ),
    /mismatch/,
  );
  assert.throws(
    () => checkedSource(info, git, { ...ctx, GITHUB_EVENT_NAME: "workflow_dispatch" }, () => event),
    /Unapproved/,
  );
});

test("required case that was discovered but never executed blocks", () => {
  const flows = [
    {
      tests: [{ gate: "bun-tests", id: "F04.01", file: "tests/authority.test.ts", title: "owner" }],
    },
  ];
  assert.throws(
    () =>
      executedMappings(flows, "bun-tests", [
        { file: "tests/authority.test.ts", title: "unrelated" },
      ]),
    /did not execute/,
  );
  assert.deepEqual(
    executedMappings(flows, "bun-tests", [{ file: "tests/authority.test.ts", title: "owner" }]),
    ["F04.01@default"],
  );
});

test("required CI job cannot be filtered or skip its verifier", () => {
  const workflow = readFileSync(".github/workflows/saas-quality.yml", "utf8");
  const check = (source) => workflowIssues(source, { atlasQuality: true });
  assert.deepEqual(check(workflow), []);
  assert.match(
    check(workflow.replace("  test:\n", "  test:\n    if: false\n")).join(),
    /each protected branch/,
  );
  assert.match(
    check(workflow.replace("run: node scripts/quality/verify-ci.mjs", "run: echo skipped")).join(),
    /required CI gate/,
  );
});

function rebind(f, change) {
  f.update("plan", change);
  const planSha256 = evidenceHash(f.bundle.plan.payload);
  for (const [name, envelope] of Object.entries(f.bundle))
    if (name !== "plan" && envelope.type) f.update(name, { planSha256 });
}

const migratedVersion = "20261208120000";
const operationId = "e62d1b94-2a2a-4700-b1e7-1c20dd980e51";
const postCatalogSha256 = "f".repeat(64);
function migratedFixture() {
  const f = fixture();
  const before = f.bundle.plan.payload.migration.before;
  rebind(f, {
    migration: {
      before,
      change: {
        version: migratedVersion,
        sqlSha256: hash,
        catalogSha256: hash,
        postCatalogSha256,
        transactional: true,
      },
    },
  });
  const ledger = [...before, migratedVersion];
  f.update("approval", { operations: ["migration", "backend", "frontend", "observe"] });
  f.update("preflight", {
    restoreEvidence: true,
    issuedAt: time(-100),
    migrationChecks: {
      rehearsed: true,
      sqlSha256: hash,
      catalogSha256: hash,
      atomicLedger: true,
      activeSessions: 0,
      rlsAclPreserved: true,
      oldAndNewCompatible: true,
    },
  });
  const initial = structuredClone(f.bundle.preflight.payload);
  f.update("preflight", {
    ledger,
    migrationChecks: { ...initial.migrationChecks, catalogSha256: postCatalogSha256 },
  });
  f.bundle.transitions = [
    f.signed("transition", {
      planSha256: evidenceHash(f.bundle.plan.payload),
      target: "prod",
      commit,
      operation: "migration",
      operationId,
      status: "PASS",
      issuedAt: time(-500),
      environment: binding.prod,
      receiptSha256: hash,
      tree,
      migration: {
        version: migratedVersion,
        sqlSha256: hash,
        catalogSha256: postCatalogSha256,
        ledger,
        atomicLedger: true,
      },
    }),
  ];
  return { ...f, initial };
}

test("WF-A1 validates the healthy post-migration ledger before backend", () => {
  const f = migratedFixture();
  assert.equal(f.authorize().status, "PASS");
});

test("WF-A1 refuses the old ledger after a migration transition", () => {
  const f = migratedFixture();
  f.update("preflight", f.initial);
  assert.throws(() => f.authorize(), /WRONG_MIGRATION_(PREDECESSOR|LEDGER)/);
});

test("WF-A2 repeatable evidence verification grants zero execution rights", () => {
  const f = fixture();
  assert.equal(f.authorize().authorization, "NONE");
  assert.equal(f.authorize().authorization, "NONE");
});

test("WF-A3 a signed quality report with no observed registry cases fails", () => {
  const f = fixture();
  f.mutateReport("ci", (report) => {
    for (const step of report.steps) {
      step.caseIds = [];
      step.caseExecutions = [];
    }
  });
  assert.throws(() => f.authorize(), /CASE_EXECUTION/);
});

test("WF-A4 re-signing a low risk declaration cannot remove real-service evidence", () => {
  const f = fixture();
  rebind(f, { risk: "R0" });
  delete f.bundle.services;
  assert.throws(() => f.authorize(), /RELEASE_RISK/);
});

test("WF-A1 exact migration can close through backend, frontend and observation", () => {
  const f = migratedFixture();
  const [migration] = f.bundle.transitions;
  f.bundle.transitions = [];
  f.update("preflight", f.initial);
  assert.equal(f.authorize("migration").status, "PASS");
  const initial = f.initial.migrationChecks;
  f.update("preflight", {
    ledger: migration.payload.migration.ledger,
    migrationChecks: { ...initial, catalogSha256: postCatalogSha256 },
  });
  f.bundle.transitions.push(migration);
  assert.equal(f.authorize().status, "PASS");
  const phase = (operation, id, timestamp) =>
    f.signed("transition", {
      ...migration.payload,
      operation,
      tree,
      operationId: id,
      issuedAt: time(timestamp),
      ready: true,
      deploymentId: operation === "backend" ? "exact-api" : "exact-web",
    });
  f.bundle.transitions.push(phase("backend", "62d1b941-a2a4-4700-81e7-1c20dd980e51", -400));
  f.bundle.build = f.signed("build", {
    planSha256: evidenceHash(f.bundle.plan.payload),
    target: "prod",
    commit,
    tree,
    targetType: "production",
    renderService: binding.prod.render,
    vercelProject: binding.prod.vercel,
    database: binding.prod.database,
    backendReady: true,
    assetSha256: hash,
    backendImageSha256: lock,
    backendDeploymentId: "exact-api",
    frontendDeploymentId: "exact-web",
  });
  assert.equal(f.authorize("frontend").status, "PASS");
  f.bundle.transitions.push(phase("frontend", "62d1b942-a2a4-4700-81e7-1c20dd980e51", -200));
  f.bundle.observation = f.signed("observation", {
    planSha256: evidenceHash(f.bundle.plan.payload),
    target: "prod",
    commit,
    issuedAt: time(-100),
    ...binding.prod,
    frontendId: "exact-web",
    backendId: "exact-api",
    assetSha256: hash,
    tls: true,
    health: 200,
    ready: 200,
    unauthenticated: 401,
    wrongOriginDenied: true,
    samples: 3,
    windowSeconds: 25,
    http5xx: 0,
    criticalErrors: 0,
    cleanupVerified: true,
  });
  assert.equal(f.authorize("observe").status, "PASS");
});

test("WF-A1 rejects missing, extra, stale and wrong catalog or SQL migration evidence", () => {
  for (const bad of [["20261208120000"], ["20261207120000", migratedVersion, "20261209120000"]]) {
    const f = migratedFixture();
    f.update("preflight", { ledger: bad });
    assert.throws(() => f.authorize(), /WRONG_MIGRATION_LEDGER/);
  }
  for (const migration of [
    { sqlSha256: lock },
    { catalogSha256: hash },
    { atomicLedger: false },
    { ledger: [] },
  ]) {
    const f = migratedFixture();
    const payload = f.bundle.transitions[0].payload;
    f.bundle.transitions = [
      f.signed("transition", { ...payload, migration: { ...payload.migration, ...migration } }),
    ];
    assert.throws(() => f.authorize(), /UNVERIFIED_MIGRATION_RECEIPT/);
  }
  const f = migratedFixture();
  f.update("preflight", { issuedAt: time(-750) });
  assert.throws(() => f.authorize(), /STALE_OR_INCOMPATIBLE_MIGRATION_READBACK/);
});

function journalFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "atlas-journal-test-"));
  const path = join(directory, "release.sqlite");
  const journal = new ReleaseJournal(path);
  t.after(() => {
    journal.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const f = fixture();
  return {
    ...f,
    journal,
    directory,
    path,
    context: { trust: f.trust, target: "prod", operation: "backend", now },
  };
}

test("WF-A2 journal locks target, rejects stale approval and reconciles crash readback once", (t) => {
  const f = journalFixture(t);
  const { operationId: id } = f.journal.reserve(f.bundle, f.context);
  assert.throws(() => f.journal.reserve(f.bundle, f.context), /ALREADY_RESERVED/);
  const replacement = fixture();
  assert.throws(
    () => f.journal.consume(id, replacement.bundle, { ...f.context, trust: replacement.trust }),
    /JOURNAL_TRUST_POLICY_MISMATCH/,
  );
  const alternate = fixture();
  rebind(alternate, { releaseId: "wf-another-release" });
  assert.throws(
    () => f.journal.reserve(alternate.bundle, { ...f.context, trust: alternate.trust }),
    /TARGET_RELEASE_LOCKED/,
  );
  assert.throws(
    () => f.journal.consume(id, f.bundle, { ...f.context, now: now + 3600_001 }),
    /INVALID_RELEASE_APPROVAL/,
  );
  const readback = (changes = {}) =>
    f.signed("transition", {
      ...f.pin,
      operationId: id,
      operation: "backend",
      issuedAt: time(0),
      environment: binding.prod,
      tree,
      status: "PASS",
      receiptSha256: hash,
      ready: true,
      deploymentId: "exact-api",
      ...changes,
    });
  assert.throws(
    () => f.journal.reconcile(id, f.bundle.plan, readback(), f.context),
    /NOT_DISPATCHED/,
  );
  assert.equal(f.journal.consume(id, f.bundle, f.context).state, "inflight");
  f.bundle.transitions = [readback()];
  f.bundle.build = f.signed("build", {
    ...f.pin,
    tree,
    targetType: "production",
    renderService: binding.prod.render,
    vercelProject: binding.prod.vercel,
    database: binding.prod.database,
    backendReady: true,
    assetSha256: hash,
    backendImageSha256: lock,
    frontendDeploymentId: "exact-web",
    backendDeploymentId: "exact-api",
  });
  const frontendContext = { ...f.context, operation: "frontend" };
  const reopened = new ReleaseJournal(f.path);
  try {
    assert.throws(
      () => reopened.reserve(f.bundle, frontendContext),
      /UNRECONCILED_JOURNAL_HISTORY/,
    );
    f.bundle.transitions = [];
    assert.throws(() => reopened.consume(id, f.bundle, f.context), /NOT_CONSUMABLE/);
    assert.throws(
      () => reopened.reconcile(id, f.bundle.plan, readback({ operationId }), f.context),
      /UNVERIFIED_JOURNAL_READBACK/,
    );
    assert.throws(
      () => reopened.reconcile(id, f.bundle.plan, readback({ issuedAt: time(-1) }), f.context),
      /UNVERIFIED_JOURNAL_READBACK/,
    );
    assert.deepEqual(reopened.reconcile(id, f.bundle.plan, readback(), f.context), {
      state: "completed",
      reconciled: true,
    });
    assert.deepEqual(f.journal.reconcile(id, f.bundle.plan, readback(), f.context), {
      state: "completed",
      reconciled: false,
    });
    assert.throws(
      () => reopened.reconcile(id, f.bundle.plan, readback({ receiptSha256: lock }), f.context),
      /CONFLICTING_OPERATION_READBACK/,
    );
    f.bundle.transitions = [readback()];
    assert.equal(reopened.reserve(f.bundle, frontendContext).state, "reserved");
  } finally {
    reopened.close();
  }
});

test("WF-A2 independent processes race on reservation and consumption; one wins each", async (t) => {
  const f = journalFixture(t);
  const script = `import { readFileSync } from "node:fs";
const {ReleaseJournal}=await import(process.argv[1]);
const [bundle,context]=JSON.parse(readFileSync(process.argv[2],"utf8"));
const journal=new ReleaseJournal(process.argv[3]);
try {
 const result=process.argv[4] ? journal.consume(process.argv[4],bundle,context) : journal.reserve(bundle,context);
 console.log(JSON.stringify(result));
} catch (error) { console.log(JSON.stringify({error:error.message})); }
finally { journal.close(); }`;
  const input = join(f.directory, "signed-fixture.json");
  writeFileSync(input, JSON.stringify([f.bundle, f.context]));
  const child = (id) =>
    promisify(execFile)(process.execPath, [
      "--input-type=module",
      "-e",
      script,
      new URL("../../../scripts/quality/release-journal.mjs", import.meta.url).href,
      input,
      f.path,
      ...(id ? [id] : []),
    ]).then(({ stdout }) => JSON.parse(stdout));
  const reservations = await Promise.all([child(), child()]);
  assert.deepEqual(reservations.map((row) => row.error ?? row.state).sort(), [
    "OPERATION_ALREADY_RESERVED",
    "reserved",
  ]);
  const id = reservations.find((row) => row.operationId).operationId;
  const outcomes = await Promise.all([child(id), child(id)]);
  assert.deepEqual(outcomes.map((row) => row.error ?? row.state).sort(), [
    "OPERATION_NOT_CONSUMABLE",
    "inflight",
  ]);
});

test("WF-A3 missing browser project, duplicates, wrong gate and missing service mapping fail", () => {
  for (const cases of [
    ["F03.02@desktop", "F03.02@mobile"],
    ["F03.02@desktop", "F03.02@desktop", "F03.02@tablet"],
    ["F02.02@default", "F03.02@mobile", "F03.02@tablet"],
  ]) {
    const f = fixture();
    f.mutateReport("ci", (report) => {
      report.steps.find((row) => row.name === "cloud-browser").caseExecutions = cases;
    });
    assert.throws(() => f.authorize(), /CASE_EXECUTION_MISMATCH/);
  }
  const f = fixture();
  f.mutateReport("services", (report) => {
    report.steps.at(-1).caseExecutions = [];
  });
  assert.throws(() => f.authorize(), /CASE_EXECUTION_MISMATCH/);
  const g = fixture();
  g.mutateReport("ci", (report) => {
    report.flow.contract.inventorySha256 = lock;
  });
  assert.throws(() => g.authorize(), /QUALITY_PROVENANCE/);
});

test("WF-A3 actual mapped execution needs separate project, exact file and one result", () => {
  const entry = {
    gate: "cloud-browser",
    id: "F03.02",
    file: "tests/frontend/contracts/verify.spec.ts",
    title: "owner",
    projects: ["desktop", "mobile"],
  };
  const registry = [{ tests: [entry] }];
  const desktop = { file: "verify.spec.ts", title: "owner", project: "desktop" };
  const mobile = { ...desktop, project: "mobile" };
  assert.deepEqual(executedMappings(registry, entry.gate, [desktop, mobile]), [
    "F03.02@desktop",
    "F03.02@mobile",
  ]);
  for (const observed of [
    [desktop],
    [desktop, desktop, mobile],
    [desktop, { ...mobile, file: "foreign/verify.spec.ts" }],
  ])
    assert.throws(() => executedMappings(registry, entry.gate, observed), /did not execute/);
  assert.throws(
    () => checkRegistryCases(registry, new Map([[entry.id, { ...entry, projects: ["desktop"] }]])),
    /Protected registry case/,
  );
});

test("WF-A4 current Git base scopes impact without losing permanent test protection", () => {
  const parent = "a155bae96bf0e14711e59dbd275a54a00aa93ec2";
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const source = flowPreflight(process.cwd(), git, parent);
  assert.equal(source.contract.base, parent);
  const oldImpact = flowPreflight(process.cwd(), git, baseline);
  assert.ok(oldImpact.changedPaths > source.changedPaths);
  const docsOnly = (...args) =>
    args[0] === "diff" && args.includes("--no-renames") && args.includes("--name-only")
      ? args.includes(parent)
        ? "docs/only.md\0"
        : ".github/workflows/saas-quality.yml\0"
      : args[0] === "ls-files" && args.includes("-o") && !args.includes("-co")
        ? ""
        : git(...args);
  assert.equal(flowPreflight(process.cwd(), docsOnly, parent).risk, "R0");
  assert.equal(flowPreflight(process.cwd(), docsOnly, baseline).risk, "R3");
  assert.throws(
    () =>
      checkedSource(
        { commit },
        () => {
          throw new Error("untrusted parent");
        },
        { ATLAS_QUALITY_BASE: checkedBase },
      ),
    /untrusted parent/,
  );
});

test("WF-A5 missing independent artifact receipt, altered digest and shared signer fail", () => {
  const f = fixture();
  delete f.bundle.artifact;
  assert.throws(() => f.authorize(), /INVALID_SIGNED_EVIDENCE/);
  const g = fixture();
  g.update("artifact", { artifactSha256: lock });
  assert.throws(() => g.authorize(), /UNVERIFIED_CI_ARTIFACT/);
  const h = fixture();
  h.trust["artifact-verifier"].key = h.trust["ci-verifier"].key;
  assert.throws(() => h.authorize(), /TRUST_ROLES_NOT_INDEPENDENT/);
  const stale = fixture();
  stale.mutateReport("ci", (report) => {
    report.startedAt = time(-90 * 3600_000);
  });
  assert.throws(() => stale.authorize(), /STALE_QUALITY_REPORT/);
  const i = fixture();
  i.update("scope", { assessment: { ...i.bundle.scope.payload.assessment, base: baseline } });
  assert.throws(() => i.authorize(), /UNVERIFIED_SCOPE/);
});

test("WF-A2 completing observation releases only its target while completed commands stay spent", (t) => {
  const f = journalFixture(t);
  const journal = f.journal;
  const transitions = [];
  f.bundle.transitions = transitions;
  const build = f.signed("build", {
    ...f.pin,
    tree,
    targetType: "production",
    renderService: binding.prod.render,
    vercelProject: binding.prod.vercel,
    database: binding.prod.database,
    backendReady: true,
    assetSha256: hash,
    backendImageSha256: lock,
    frontendDeploymentId: "exact-web",
    backendDeploymentId: "exact-api",
  });
  for (const [index, operation] of ["backend", "frontend", "observe"].entries()) {
    const at = now + index * 100;
    const context = { ...f.context, operation, now: at };
    if (index > 0) f.bundle.build = build;
    if (operation === "observe")
      f.bundle.observation = f.signed("observation", {
        ...f.pin,
        ...binding.prod,
        issuedAt: time(index * 100),
        frontendId: "exact-web",
        backendId: "exact-api",
        assetSha256: hash,
        tls: true,
        health: 200,
        ready: 200,
        unauthenticated: 401,
        wrongOriginDenied: true,
        samples: 3,
        windowSeconds: 20,
        http5xx: 0,
        criticalErrors: 0,
        cleanupVerified: true,
      });
    const { operationId } = journal.reserve(f.bundle, context);
    journal.consume(operationId, f.bundle, context);
    const digest = operation === "observe" ? evidenceHash(f.bundle.observation.payload) : hash;
    const signed = f.signed("transition", {
      ...f.pin,
      tree,
      operationId,
      operation,
      status: "PASS",
      issuedAt: time(index * 100),
      environment: binding.prod,
      receiptSha256: digest,
      observationSha256: digest,
      ready: true,
      deploymentId: operation === "backend" ? "exact-api" : "exact-web",
    });
    assert.equal(journal.reconcile(operationId, f.bundle.plan, signed, context).state, "completed");
    transitions.push(signed);
  }
  f.bundle.transitions = [];
  assert.throws(() => journal.reserve(f.bundle, f.context), /ALREADY_RESERVED/);
  rebind(f, { issuedAt: time(-800) });
  assert.throws(() => journal.reserve(f.bundle, f.context), /RELEASE_ID_ALREADY_BOUND/);
  const next = fixture();
  rebind(next, { releaseId: "wf-next-release" });
  assert.equal(journal.reserve(next.bundle, { ...f.context, trust: next.trust }).state, "reserved");
});

test("WF-A3 rejects an undeclared browser project for a mapped case", () => {
  assert.throws(
    () =>
      executedMappings(
        [
          {
            tests: [
              {
                gate: "cloud-browser",
                id: "F03.02",
                file: "tests/frontend/contracts/sample.spec.ts",
                title: "same",
                projects: ["desktop"],
              },
            ],
          },
        ],
        "cloud-browser",
        [
          {
            file: "sample.spec.ts",
            title: "same",
            project: "desktop",
          },
          {
            file: "sample.spec.ts",
            title: "same",
            project: "tablet",
          },
        ],
      ),
    /Unexpected mapped project/,
  );
});
