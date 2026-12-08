import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { checkedSource } from "./checked-source.mjs";
import { verifyCiServices } from "./ci-services-evidence.mjs";
import { flowPreflight } from "./flow-policy.mjs";
import { checkQuality, qualitySteps } from "./release-policy.mjs";
import { sourceFingerprint } from "./run-policy.mjs";

const report = JSON.parse(readFileSync(process.env.ATLAS_QUALITY_REPORT, "utf8"));
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const info = {
  commit: git("rev-parse", "HEAD"),
  tree: git("rev-parse", "HEAD^{tree}"),
  clean: git("status", "--porcelain", "--untracked-files=all") === "",
};
const source = checkedSource(info, git, process.env);
const root = realpathSync(process.cwd());
const { contract } = flowPreflight(root, git, source.base);
if (
  !source.runId ||
  report.commit !== info.commit ||
  report.checkedBase !== source.base ||
  report.checkedHead !== source.head ||
  report.ciRun?.id !== source.runId ||
  report.ciRun?.attempt !== source.attempt ||
  !/^[a-f0-9]{64}$/.test(report.fingerprint)
)
  throw new Error("Checked source and quality report differ.");
const candidate = {
  tree: info.tree,
  lock: createHash("sha256").update(readFileSync("bun.lock")).digest("hex"),
  sourceFingerprint: sourceFingerprint(root, git),
  commit: source.head,
  checkedCommit: info.commit,
};
checkQuality(report, candidate, [...qualitySteps, "ci-browser-install"], "local", contract);
const services = JSON.parse(readFileSync(process.env.ATLAS_CI_SERVICES_REPORT, "utf8"));
const servicesSha256 = verifyCiServices(services, source, candidate, report, contract);
console.log(JSON.stringify({ status: "PASS", authorization: "NONE", servicesSha256 }));
