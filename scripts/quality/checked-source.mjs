import { readFileSync } from "node:fs";
import { baseline } from "./flow-policy.mjs";

const exact = (value) => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const branches = new Set(["main", "atlas-staging"]);
const repo = "OgerFurkan/yds-atlas-pro";

export function checkedSource(
  info,
  git,
  env,
  read = (path) => JSON.parse(readFileSync(path, "utf8")),
) {
  if (env.GITHUB_ACTIONS !== "true") {
    const base = env.ATLAS_QUALITY_BASE ?? baseline;
    if (!exact(base)) throw new Error("Local quality base must be an exact commit.");
    if (base !== baseline) git("merge-base", "--is-ancestor", baseline, base);
    return { kind: "local", base, head: info.commit };
  }
  const eventName = env.GITHUB_EVENT_NAME;
  const event = read(env.GITHUB_EVENT_PATH);
  const runId = Number(env.GITHUB_RUN_ID);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (
    !info.clean ||
    env.GITHUB_REPOSITORY !== repo ||
    event.repository?.full_name !== repo ||
    env.GITHUB_SHA !== info.commit ||
    !Number.isSafeInteger(runId) ||
    runId < 1 ||
    !Number.isSafeInteger(attempt) ||
    attempt < 1
  )
    throw new Error("Unverified CI checkout identity.");
  if (eventName === "pull_request") {
    const pr = event.pull_request;
    const base = pr?.base?.sha;
    const head = pr?.head?.sha;
    if (
      !exact(base) ||
      !exact(head) ||
      !branches.has(pr.base.ref) ||
      pr.base.repo?.full_name !== repo ||
      !Number.isSafeInteger(event.number) ||
      env.GITHUB_REF !== `refs/pull/${event.number}/merge` ||
      git("show", "-s", "--format=%P", info.commit) !== base + " " + head ||
      git("rev-parse", head + "^{tree}") !== info.tree
    )
      throw new Error("PR merge/base/head tree mismatch.");
    return { kind: eventName, base, head, runId, attempt };
  }
  if (
    eventName === "push" &&
    event.ref === env.GITHUB_REF &&
    env.GITHUB_REF?.startsWith("refs/heads/") &&
    branches.has(env.GITHUB_REF.slice("refs/heads/".length)) &&
    event.after === info.commit &&
    exact(event.before) &&
    event.before !== "0".repeat(40)
  ) {
    git("merge-base", "--is-ancestor", event.before, info.commit);
    return { kind: eventName, base: event.before, head: info.commit, runId, attempt };
  }
  throw new Error("Unapproved CI branch or trigger.");
}
