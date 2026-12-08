import { createHash, createPublicKey, verify } from "node:crypto";
import { qualityMinimum } from "./flow-policy.mjs";
import { checkMigration, checkMigrationReceipt } from "./release-migration.mjs";
import {
  checkObservedCases,
  checkScope,
  requireEvidence as require,
  sha40,
  sha64,
} from "./release-quality-evidence.mjs";

export const binding = Object.freeze({
  staging: {
    web: "https://yds-atlas-staging.vercel.app",
    api: "https://yds-atlas-api-staging.onrender.com",
    database: "mxsjocfbsquveeuogspe",
    render: "srv-dbs3l6gae00c73diut30",
    vercel: "prj_OcTSD4BAGSCKo6EVuAvicphykfSr",
  },
  prod: {
    web: "https://yds-atlas-pro.vercel.app",
    api: "https://yds-atlas-api.onrender.com",
    database: "desanpeigzzuimmtxesx",
    render: "srv-dbq3eejrjlhs73b4gnc0",
    vercel: "prj_ajhYxGMBqPILxdCbPLjQyKClatl9",
  },
});
const workflows = "OgerFurkan/yds-atlas-pro";
const operationIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hour = 3600_000;
const lifetime = Object.freeze({
  plan: 72 * hour,
  scope: 72 * hour,
  artifact: 72 * hour,
  approval: 24 * hour,
  ci: 72 * hour,
  services: 72 * hour,
  preflight: hour,
  staging: 72 * hour,
  build: 24 * hour,
  transition: hour,
  observation: hour,
  advisory: 24 * hour,
});
const roles = Object.freeze({
  plan: "release-reviewer",
  scope: "source-verifier",
  artifact: "artifact-verifier",
  approval: "product-owner",
  ci: "ci-verifier",
  services: "service-verifier",
  preflight: "platform-verifier",
  staging: "service-verifier",
  build: "platform-verifier",
  transition: "platform-verifier",
  observation: "platform-verifier",
  advisory: "security-verifier",
});
export const qualitySteps = [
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
];

export function canonical(value) {
  if (value === null || ["string", "boolean"].includes(typeof value)) return JSON.stringify(value);
  if (Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  require(value && Object.getPrototypeOf(value) === Object.prototype, "INVALID_EVIDENCE_VALUE");
  return (
    "{" +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
      .join(",") +
    "}"
  );
}

export const evidenceHash = (value) => createHash("sha256").update(canonical(value)).digest("hex");
export const evidenceBytes = (envelope) =>
  Buffer.from(
    canonical({
      version: 1,
      type: envelope.type,
      issuer: envelope.issuer,
      payload: envelope.payload,
    }),
  );

export function issueAt(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    ? Date.parse(value)
    : NaN;
}

function authenticated(envelope, type, trust, now, expectedOldHash) {
  require(envelope?.type === type &&
    typeof envelope.issuer === "string" &&
    typeof envelope.signature === "string" &&
    /^[A-Za-z0-9_-]{86}$/.test(envelope.signature), "INVALID_SIGNED_EVIDENCE");
  const principal = Object.hasOwn(trust, envelope.issuer) && trust[envelope.issuer];
  require(principal?.role === roles[type], "UNTRUSTED_ISSUER");
  const key = createPublicKey(principal.key);
  require(key.asymmetricKeyType === "ed25519" &&
    verify(
      null,
      evidenceBytes(envelope),
      key,
      Buffer.from(envelope.signature, "base64url"),
    ), "FORGED_EVIDENCE");
  const time = issueAt(envelope.payload.issuedAt);
  require(time <= now &&
    (now - time <= lifetime[type] ||
      (expectedOldHash && evidenceHash(envelope.payload) === expectedOldHash)), "STALE_EVIDENCE");
  return envelope.payload;
}

function checkReportAge(report, envelope, window) {
  const started = issueAt(report?.startedAt);
  const finished = issueAt(report?.finishedAt);
  const attested = issueAt(envelope.issuedAt);
  require(started <= finished &&
    finished <= attested &&
    attested - started <= window, "STALE_QUALITY_REPORT");
}

export function checkQuality(report, plan, must, mode, scope) {
  require(report?.version === 2 &&
    report.profile === mode &&
    report.status === "PASS" &&
    report.clean &&
    report.tree === plan.tree &&
    report.lockSha256 === plan.lock &&
    report.fingerprint === plan.sourceFingerprint &&
    report.checkedBase === scope.base &&
    report.checkedHead === plan.commit &&
    report.flow?.contract &&
    evidenceHash(report.flow.contract) === evidenceHash(scope) &&
    Array.isArray(report.steps), "QUALITY_PROVENANCE");
  if (mode === "services")
    require(report.commit === (plan.checkedCommit ?? plan.commit), "WRONG_COMMIT");
  const steps = new Map(report.steps.map((step) => [step.name, step]));
  require(steps.size === report.steps.length &&
    report.steps.every((s) => s.status === "PASS" && s.code === 0), "FAILED_OR_SKIPPED_GATE");
  for (const name of must) {
    const row = steps.get(name);
    require(row?.status === "PASS" && row.code === 0, "MISSING_REQUIRED_GATE");
    if (qualityMinimum[name])
      require(Number.isSafeInteger(row.executed) &&
        row.executed >= qualityMinimum[name], "MISSING_TEST_EXECUTION");
  }
  checkObservedCases(steps, must, scope);
  if (mode === "services")
    require(steps.get("real-services").cleanupVerified === true, "FAILED_CLEANUP");
  const builds = mode === "services" ? ["real-browser-build"] : ["guest-build", "cloud-build"];
  for (const name of builds) {
    const artifact = steps.get(name).artifact;
    require(Number.isSafeInteger(artifact?.files) &&
      artifact.files > 0 &&
      sha64(artifact.sha256), "MISSING_BUILD_PROVENANCE");
  }
}

function checkTransition(executed, plan, scope, operation) {
  require(executed.operation === operation &&
    executed.status === "PASS" &&
    operationIdPattern.test(executed.operationId) &&
    Object.entries(scope).every(([key, value]) => value === executed.environment?.[key]) &&
    executed.tree === plan.tree &&
    sha64(executed.receiptSha256), "UNVERIFIED_TRANSITION");
  if (operation === "migration") checkMigrationReceipt(plan, executed.migration);
  if (["backend", "frontend"].includes(operation))
    require(typeof executed.deploymentId === "string" &&
      executed.deploymentId.length > 0 &&
      executed.ready === true, "UNVERIFIED_DEPLOYMENT_READBACK");
  if (operation === "observe")
    require(executed.observationSha256 ===
      executed.receiptSha256, "UNVERIFIED_OBSERVATION_READBACK");
}

export function verifyJournalReadback(planEnvelope, transitionEnvelope, claim, trust, now) {
  checkTrust(trust);
  const plan = authenticated(planEnvelope, "plan", trust, now, claim.planSha256);
  const transition = authenticated(transitionEnvelope, "transition", trust, now);
  require(evidenceHash(plan) === claim.planSha256 &&
    plan.target === claim.target &&
    transition.planSha256 === claim.planSha256 &&
    transition.target === claim.target &&
    transition.commit === plan.commit &&
    transition.operationId === claim.operationId &&
    issueAt(transition.issuedAt) >= claim.dispatchedAt, "UNVERIFIED_JOURNAL_READBACK");
  checkTransition(transition, plan, binding[claim.target], claim.operation);
  if (claim.operation === "observe")
    require(transition.observationSha256 ===
      claim.observationSha256, "UNVERIFIED_OBSERVATION_READBACK");
  return evidenceHash(transition);
}

function checkTrust(trust) {
  const keys = new Map();
  for (const principal of Object.values(trust)) {
    const fingerprint = createPublicKey(principal.key)
      .export({ type: "spki", format: "der" })
      .toString("hex");
    require(!keys.has(fingerprint) ||
      keys.get(fingerprint) === principal.role, "TRUST_ROLES_NOT_INDEPENDENT");
    keys.set(fingerprint, principal.role);
  }
}

export function verifyRelease(bundle, { trust, now = Date.now(), target, operation }) {
  require(Object.hasOwn(binding, target), "WRONG_ENVIRONMENT");
  checkTrust(trust);
  const scope = binding[target];
  const read = (value, type) => authenticated(value, type, trust, now);
  const plan = read(bundle.plan, "plan");
  require(plan.repository === workflows &&
    plan.target === target &&
    Object.entries(scope).every(
      ([key, value]) => value === plan.environment?.[key],
    ), "WRONG_ENVIRONMENT");
  require(sha40(plan.commit) &&
    sha40(plan.tree) &&
    sha40(plan.baseline) &&
    sha64(plan.lock) &&
    sha64(plan.sourceFingerprint) &&
    sha64(plan.assessmentSha256) &&
    /^[a-z0-9-]{8,50}$/.test(plan.releaseId) &&
    /^R[0-3]$/.test(plan.risk), "INVALID_RELEASE_IDENTITY");
  const order =
    plan.migration?.change === null
      ? ["backend", "frontend", "observe"]
      : ["migration", "backend", "frontend", "observe"];
  require(order.includes(operation), "UNAUTHORIZED_OPERATION");
  const pinned = evidenceHash(plan);
  const bound = (item, type) => {
    const value = read(item, type);
    require(value.planSha256 === pinned &&
      value.target === target &&
      value.commit === plan.commit, "WRONG_CANDIDATE_OR_ENVIRONMENT");
    return value;
  };
  const approval = bound(bundle.approval, "approval");
  require(Array.isArray(approval.operations) &&
    new Set(approval.operations).size === approval.operations.length &&
    approval.operations.includes(operation) &&
    approval.operations.every((op) => order.includes(op)) &&
    issueAt(approval.expiresAt) > now &&
    issueAt(approval.expiresAt) - issueAt(approval.issuedAt) <= lifetime.approval &&
    approval.maxCostTRY === 0, "INVALID_RELEASE_APPROVAL");
  const live = bound(bundle.preflight, "preflight");
  require(Object.entries(scope).every(([key, value]) => value === live.environment?.[key]) &&
    live.protectedBranch === true &&
    live.ciRequired === true &&
    live.renderAutoDeploy === false &&
    live.vercelAutoDeploy === false &&
    live.providerIdentityVerified === true &&
    live.freeBudgetVerified === true &&
    live.costTRY === 0 &&
    live.pendingConfiguration === false, "UNSAFE_HOSTED_PREFLIGHT");
  require(live.rollback?.frontendId &&
    live.rollback?.backendId &&
    sha40(live.rollback.commit) &&
    live.rollback.commit === plan.baseline &&
    live.rollback.pendingJournalCompatible === true &&
    live.rollback.schemaCompatible === true &&
    live.rollback.securityPreserved === true &&
    live.rollback.mode === "application-only", "UNSAFE_ROLLBACK");
  const transitions = bundle.transitions ?? [];
  const index = order.indexOf(operation);
  require(Array.isArray(transitions) &&
    transitions.length === index, "WRONG_ROLLOUT_ORDER_OR_REPLAY");
  const readbacks = transitions.map((item, i) => {
    const executed = bound(item, "transition");
    checkTransition(executed, plan, scope, order[i]);
    if (i > 0)
      require(issueAt(executed.issuedAt) >
        issueAt(transitions[i - 1].payload.issuedAt), "UNORDERED_TRANSITION");
    return executed;
  });
  require(new Set(readbacks.map(({ operationId }) => operationId)).size ===
    readbacks.length, "REPLAYED_TRANSITION");
  checkMigration(
    live,
    plan,
    readbacks.find((entry) => entry.operation === "migration"),
    issueAt,
  );
  const assessment = bound(bundle.scope, "scope").assessment;
  require(assessment && evidenceHash(assessment) === plan.assessmentSha256, "UNVERIFIED_SCOPE");
  checkScope(assessment, plan, live.protectedBase);
  const {
    candidate: _candidate,
    tree: _tree,
    lock: _lock,
    sourceFingerprint: _fingerprint,
    ...contract
  } = assessment;
  if (plan.migration.change && !live.restoreEvidence) {
    const exception = approval.exceptions?.restore;
    require(typeof exception?.reason === "string" &&
      exception.reason.length >= 12 &&
      issueAt(exception.expiresAt) > now &&
      issueAt(exception.expiresAt) <=
        issueAt(approval.expiresAt), "RESTORE_PROOF_OR_SCOPED_DECISION_REQUIRED");
  }
  const ci = bound(bundle.ci, "ci");
  require(ci.repository === workflows &&
    ci.workflow === ".github/workflows/saas-quality.yml" &&
    ci.conclusion === "success" &&
    ci.requiredJob === "test" &&
    ci.requiredJobConclusion === "success" &&
    Number.isSafeInteger(ci.runId) &&
    ci.runId > 0 &&
    Number.isSafeInteger(ci.attempt) &&
    ci.attempt > 0 &&
    ci.head === plan.commit &&
    ci.headTree === plan.tree &&
    ci.checkedTree === plan.tree &&
    ci.checkedCommit === ci.report?.commit &&
    sha40(ci.checkedCommit) &&
    sha40(ci.checkedBase) &&
    ci.checkedBase === live.protectedBase &&
    ci.report.checkedBase === ci.checkedBase &&
    ci.report.checkedHead === ci.head &&
    ci.report.ciRun?.id === ci.runId &&
    ci.report.ciRun?.attempt === ci.attempt &&
    ["pull_request", "push"].includes(ci.report.sourceContext) &&
    ci.reportSha256 === evidenceHash(ci.report) &&
    sha64(ci.artifactSha256), "UNVERIFIED_CI_EVIDENCE");
  checkReportAge(ci.report, ci, lifetime.ci);
  const artifact = bound(bundle.artifact, "artifact");
  require(artifact.repository === workflows &&
    artifact.runId === ci.runId &&
    artifact.attempt === ci.attempt &&
    artifact.checkedCommit === ci.checkedCommit &&
    artifact.checkedTree === ci.checkedTree &&
    Number.isSafeInteger(artifact.artifactId) &&
    artifact.artifactId > 0 &&
    artifact.artifactSha256 === ci.artifactSha256 &&
    artifact.reportSha256 === ci.reportSha256, "UNVERIFIED_CI_ARTIFACT");
  checkQuality(ci.report, plan, [...qualitySteps, "ci-browser-install"], "local", contract);
  if (["R2", "R3"].includes(plan.risk)) {
    const services = bound(bundle.services, "services");
    require(services.fixture === "disposable-auth-postgrest-postgresql" &&
      services.reportSha256 === evidenceHash(services.report), "UNVERIFIED_REAL_SERVICES");
    checkReportAge(services.report, services, lifetime.services);
    checkQuality(
      services.report,
      plan,
      [
        "runtime",
        "flow-preflight",
        "repository-audit",
        "diff-check",
        "real-browser-build",
        "real-services",
      ],
      "services",
      contract,
    );
    const images = services.report.steps.find(
      (entry) => entry.name === "real-services",
    )?.fixtureImageIds;
    require(images?.length === 3 &&
      images.every(sha64) &&
      new Set(images).size === 3, "UNVERIFIED_FIXTURE_IMAGES");
  }
  const advisory = bound(bundle.advisory, "advisory");
  require(advisory.status === "PASS" &&
    advisory.lock === plan.lock &&
    advisory.high === 0 &&
    advisory.critical === 0 &&
    advisory.packages > 0, "ADVISORY_GATE");
  if (target === "prod") {
    const accepted = bound(bundle.staging, "staging");
    require(accepted.actualTarget === "staging" &&
      Object.entries(binding.staging).every(
        ([key, value]) => value === accepted.environment?.[key],
      ) &&
      accepted.frontendCommit === plan.commit &&
      accepted.backendCommit === plan.commit &&
      accepted.status === "PASS" &&
      accepted.ownerAcceptance === true &&
      accepted.cleanupVerified === true, "STAGING_GATE");
  }
  if (["frontend", "observe"].includes(operation)) {
    const build = bound(bundle.build, "build");
    require(build.tree === plan.tree &&
      build.targetType === "production" &&
      build.renderService === scope.render &&
      build.vercelProject === scope.vercel &&
      build.database === scope.database &&
      build.backendReady === true &&
      sha64(build.assetSha256) &&
      sha64(build.backendImageSha256) &&
      build.frontendDeploymentId &&
      build.backendDeploymentId ===
        readbacks.find((row) => row.operation === "backend")
          ?.deploymentId, "WRONG_BUILD_OR_ENVIRONMENT");
    if (operation === "observe") {
      const observation = bound(bundle.observation, "observation");
      require(readbacks.find((row) => row.operation === "frontend")?.deploymentId ===
        build.frontendDeploymentId &&
        issueAt(observation.issuedAt) > issueAt(readbacks.at(-1).issuedAt) &&
        observation.web === scope.web &&
        observation.api === scope.api &&
        observation.database === scope.database &&
        observation.frontendId === build.frontendDeploymentId &&
        observation.backendId === build.backendDeploymentId &&
        observation.assetSha256 === build.assetSha256 &&
        observation.tls === true &&
        observation.health === 200 &&
        observation.ready === 200 &&
        observation.unauthenticated === 401 &&
        observation.wrongOriginDenied === true &&
        Number.isSafeInteger(observation.samples) &&
        observation.samples >= 3 &&
        observation.windowSeconds > 0 &&
        observation.http5xx === 0 &&
        observation.criticalErrors === 0 &&
        observation.cleanupVerified === true, "POST_RELEASE_CHECK_FAILED");
    }
  }
  return {
    status: "PASS",
    authorization: "NONE",
    releaseId: plan.releaseId,
    operation,
    target,
    commit: plan.commit,
    tree: plan.tree,
    planSha256: pinned,
    at: new Date(now).toISOString(),
  };
}
