import { matchesFixtureImages } from "./ci-fixture-images.mjs";
import { checkQuality, evidenceHash } from "./release-policy.mjs";

export const serviceSteps = [
  "runtime",
  "flow-preflight",
  "repository-audit",
  "diff-check",
  "real-browser-build",
  "real-services",
];

export function verifyCiServices(report, source, candidate, local, contract) {
  if (
    report?.platform !== "linux" ||
    report.sourceContext !== source.kind ||
    report.ciRun?.id !== source.runId ||
    report.ciRun?.attempt !== source.attempt ||
    report.commit !== candidate.checkedCommit ||
    report.checkedBase !== source.base ||
    report.checkedHead !== source.head ||
    !source.runId ||
    !Number.isFinite(Date.parse(report.startedAt)) ||
    !Number.isFinite(Date.parse(report.finishedAt)) ||
    Date.parse(report.startedAt) < Date.parse(local.finishedAt) ||
    Date.parse(report.startedAt) > Date.parse(report.finishedAt) ||
    report.node !== local.node ||
    report.bun !== local.bun ||
    report.fingerprint !== local.fingerprint ||
    report.steps?.length !== serviceSteps.length
  )
    throw new Error("Linux services evidence has the wrong execution identity.");
  checkQuality(report, candidate, serviceSteps, "services", contract);
  const observed = report.steps.find((row) => row.name === "real-services");
  if (!matchesFixtureImages(observed.fixtureImageIds))
    throw new Error("Linux services evidence uses incorrect image pins.");
  return evidenceHash(report);
}
