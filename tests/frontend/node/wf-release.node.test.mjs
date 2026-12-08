import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkedSource } from "../../../scripts/quality/checked-source.mjs";
import { workflowIssues } from "../../../scripts/quality/engineering-policy.mjs";
import {
  baseline,
  checkTestDiff,
  executedMappings,
  impact,
  qualityMinimum,
} from "../../../scripts/quality/flow-policy.mjs";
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
    migration: { before: ["20261207120000"], change: null },
  });
  const pin = { planSha256: evidenceHash(plan.payload), target: "prod", commit };
  const report = {
    version: 1,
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
      { name: "real-browser-build", status: "PASS", code: 0 },
      {
        name: "real-services",
        status: "PASS",
        code: 0,
        executed: 2,
        cleanupVerified: true,
        fixtureImageIds: [hash, hash, hash],
      },
    ],
  };
  const bundle = {
    plan,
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
  }
  const authorize = (operation = "backend", target = "prod") =>
    verifyRelease(bundle, { trust, now, target, operation });
  return { bundle, pin, signed, update, mutateReport, authorize };
}

test("valid exact rollout requires ordered independent evidence and closure readback", () => {
  const { authorize, bundle, pin, signed } = fixture();
  assert.equal(authorize().status, "PASS");
  const transition = (operation) =>
    signed("transition", {
      ...pin,
      operation,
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
    ["F04.01"],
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
