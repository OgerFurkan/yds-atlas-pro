import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isLocalDockerSocket,
  matchesFixtureImages,
} from "../../../scripts/quality/ci-fixture-images.mjs";
import { serviceSteps, verifyCiServices } from "../../../scripts/quality/ci-services-evidence.mjs";
import { workflowIssues } from "../../../scripts/quality/engineering-policy.mjs";

const commit = "a".repeat(40),
  merge = "d".repeat(40),
  base = "b".repeat(40);
const hash = "c".repeat(64);
const images = [
  "ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f",
  "1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b",
  "1347d7552b88f17832912c06afbf7c43209af6eeeb60834b04aae12c9bd9d5cc",
];
const contract = {
  base,
  expectedCases: { "real-services": ["F02.01@default"] },
  executionFloors: { "real-services": 1 },
};
const source = { kind: "pull_request", base, head: commit, runId: 123, attempt: 2 };
const candidate = { commit, checkedCommit: merge, tree: base, lock: hash, sourceFingerprint: hash };
const local = {
  fingerprint: hash,
  finishedAt: "2026-12-08T08:01:00Z",
  node: "v24.22.3",
  bun: "1.3.5",
};

function evidence() {
  return {
    version: 2,
    status: "PASS",
    profile: "services",
    clean: true,
    commit: merge,
    checkedBase: base,
    checkedHead: commit,
    tree: base,
    fingerprint: hash,
    lockSha256: hash,
    node: local.node,
    bun: local.bun,
    platform: "linux",
    sourceContext: source.kind,
    ciRun: { id: source.runId, attempt: source.attempt },
    flow: { contract },
    startedAt: "2026-12-08T08:01:01Z",
    finishedAt: "2026-12-08T08:04:00Z",
    steps: serviceSteps.map((name) => ({
      name,
      status: "PASS",
      code: 0,
      ...(name === "real-browser-build" && { artifact: { files: 18, sha256: hash } }),
      ...(name === "real-services" && {
        executed: 2,
        caseExecutions: ["F02.01@default"],
        cleanupVerified: true,
        fixtureImageIds: [...images],
      }),
    })),
  };
}

test("hosted service gate binds Linux execution to the exact GitHub run, tree and fixture pins", () => {
  const check = (report) => verifyCiServices(report, source, candidate, local, contract);
  assert.match(check(evidence()), /^[a-f0-9]{64}$/);
  for (const changes of [
    { platform: "win32" },
    { commit },
    { tree: commit },
    { checkedHead: base },
    { ciRun: { id: 123, attempt: 1 } },
    { startedAt: "2026-12-08T08:00:00Z" },
  ])
    assert.throws(() => check({ ...evidence(), ...changes }));
  for (const changes of [
    { cleanupVerified: false },
    { fixtureImageIds: [images[0], images[0], images[2]] },
    { status: "SKIP" },
    { caseExecutions: [] },
  ]) {
    const report = evidence();
    Object.assign(report.steps.at(-1), changes);
    assert.throws(() => check(report));
  }
  const missing = evidence();
  missing.steps.pop();
  assert.throws(() => check(missing));
  assert.equal(matchesFixtureImages([...images].reverse()), false);
});

test("standard Ubuntu /run Docker socket stays root-owned and the final path cannot be a symlink", () => {
  const unixSocket = { uid: 0, isSocket: () => true };
  assert.equal(isLocalDockerSocket("/run/docker.sock", unixSocket), true);
  assert.equal(isLocalDockerSocket("/var/run/docker.sock", unixSocket), true);
  assert.equal(isLocalDockerSocket("/tmp/docker.sock", unixSocket), false);
  assert.equal(isLocalDockerSocket("/run/docker.sock", { ...unixSocket, uid: 1000 }), false);
  assert.equal(
    isLocalDockerSocket("/run/docker.sock", { ...unixSocket, isSocket: () => false }),
    false,
  );
});

test("protected test workflow rejects omitted Linux service work or an independently swapped receipt path", () => {
  const workflow = readFileSync(".github/workflows/saas-quality.yml", "utf8");
  assert.deepEqual(workflowIssues(workflow, { atlasQuality: true }), []);
  for (const modified of [
    workflow.replace("run: bun run quality:services --synthetic-schema", "run: echo skipped"),
    workflow.replace("ATLAS_CI_SERVICES_REPORT:", "WRONG_REPORT:"),
    workflow.replace("run: node scripts/quality/ci-fixture-images.mjs", "run: echo stale"),
  ])
    assert.ok(workflowIssues(modified, { atlasQuality: true }).length > 0);
});
