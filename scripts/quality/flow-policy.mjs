import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeSource, sourcePaths } from "./run-policy.mjs";
import { importReferences, resolveSource } from "./shared-imports.mjs";

export const flowFile = "scripts/quality/flow-registry.json";
export const baseline = "472a8409c315a0f4736785376b0f6b0a99cc0d2d";
export const qualityMinimum = Object.freeze({
  "bun-tests": 424,
  "node-tests": 103,
  pglite: 18,
  "guest-browser": 157,
  "cloud-browser": 194,
  "cold-dev": 1,
  fixtures: 2,
  "real-services": 2,
});
const browserProjects = Object.freeze({
  "guest-browser": ["desktop", "mobile"],
  "cloud-browser": ["desktop", "mobile", "tablet"],
  "cold-dev": ["default"],
  fixtures: ["default"],
});
const browserRoots = {
  "guest-browser": "e2e",
  "cloud-browser": "contracts",
  "cold-dev": "dev",
  fixtures: "dev",
};
const digest = (value) => createHash("sha256").update(value).digest("hex");
export const testPath = (name) =>
  /^tests\//.test(name) && /(?:[._-](?:test|spec))\.[cm]?[jt]sx?$/.test(name);

export function hasCase(source, title) {
  return declarations(source).includes(title);
}

function declarations(source) {
  return [
    ...source.matchAll(
      /\b(?:test|it)(?:\.(?:skip|only|todo|fixme|fail|concurrent|serial))?(?:\.skipIf\([^\r\n]*?\))?\(\s*(['"`])((?:\\.|(?!\1)[^\r\n])*)\1/g,
    ),
  ].map((match) => match[2]);
}

function countTitles(titles) {
  const counts = new Map();
  for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1);
  return counts;
}

export function checkTestDiff(oldFiles, newFiles) {
  for (const [file, oldSource] of oldFiles) {
    const current = newFiles.get(file);
    if (current === undefined) throw new Error(`Required test deleted: ${file}`);
    if (current === oldSource) continue;
    const currentNames = countTitles(declarations(current));
    for (const [title, count] of countTitles(declarations(oldSource))) {
      if ((currentNames.get(title) ?? 0) < count)
        throw new Error(`Required test case removed: ${file} · ${title}`);
    }
    const markers = (source) =>
      countTitles(
        [
          ...source.matchAll(
            /^\s*(?:await\s+)?(?:test|it|describe)\s*\.\s*(?:skip|only|todo|fixme|fail)\s*\([^\r\n]*/gm,
          ),
        ].map((v) => v[0]),
      );
    const before = markers(oldSource);
    for (const [line, count] of markers(current)) {
      if (count > (before.get(line) ?? 0)) throw new Error(`New skipped/focused test: ${file}`);
    }
  }
  for (const [file, source] of newFiles) {
    if (
      !oldFiles.has(file) &&
      /^\s*(?:await\s+)?(?:test|it|describe)\s*\.\s*(?:skip|only|todo|fixme|fail)\s*\(/m.test(
        source,
      )
    )
      throw new Error(`New skipped/focused test file: ${file}`);
  }
}

function matches(path, root) {
  return root.endsWith("/") ? path.startsWith(root) : path === root;
}

export function validateRegistry(flows, files, read) {
  const ids = new Set(flows.map((flow) => flow.id));
  if (
    ids.size < 22 ||
    ids.size !== flows.length ||
    Array.from({ length: 22 }, (_, i) => `F${String(i + 1).padStart(2, "0")}`).some(
      (id) => !ids.has(id),
    )
  )
    throw new Error("Flow registry identity set is incomplete.");
  const cases = new Set();
  const dataset = new Set(files);
  for (const flow of flows) {
    if (
      !flow.owner ||
      !/^R[0-3]$/.test(flow.risk) ||
      !flow.contract ||
      !flow.paths.length ||
      !flow.tests.length ||
      !flow.gap ||
      flow.dependsOn.some((id) => !ids.has(id))
    )
      throw new Error(`Flow metadata is incomplete: ${flow.id}`);
    for (const path of flow.paths) {
      if (!files.some((file) => matches(file, path)))
        throw new Error(`Unmapped source: ${flow.id} · ${path}`);
    }
    for (const [file, symbol] of [...flow.api, ...flow.sql]) {
      if (!dataset.has(file) || !read(file).includes(symbol))
        throw new Error(`Unmapped contract: ${flow.id} · ${file}`);
    }
    for (const test of flow.tests) {
      if (
        cases.has(test.id) ||
        !test.id.startsWith(flow.id + ".") ||
        !dataset.has(test.file) ||
        !hasCase(read(test.file), test.title) ||
        !(test.gate in qualityMinimum) ||
        !test.assertion ||
        !test.fixture ||
        !test.environment ||
        (Object.hasOwn(browserProjects, test.gate)
          ? !Array.isArray(test.projects) ||
            !test.projects.length ||
            new Set(test.projects).size !== test.projects.length ||
            test.projects.some((name) => !browserProjects[test.gate].includes(name))
          : test.projects !== undefined)
      )
        throw new Error(`Unmapped executable case: ${test.id}`);
      cases.add(test.id);
    }
  }
  return cases.size;
}

export function impact(flows, paths) {
  const hit = new Set();
  let broad = false;
  for (const path of paths) {
    if (
      /^(?:scripts\/quality\/|\.github\/|packages\/shared\/|supabase\/migrations\/|backend\/src\/(?:routes|config|shared)\/|frontend\/src\/(?:app|shared)\/)/.test(
        path,
      ) ||
      /^(?:bun\.lock|package\.json|render\.yaml|vercel\.json|\.node-version)$/.test(path)
    )
      broad = true;
    const selected = flows.filter(
      (f) =>
        f.paths.some((prefix) => matches(path, prefix)) ||
        f.tests.some((test) => test.file === path),
    );
    if (!selected.length && !/^(?:docs\/|AGENTS\.md$|README\.md$)/.test(path)) broad = true;
    for (const f of selected) hit.add(f.id);
  }
  if (broad) for (const f of flows) hit.add(f.id);
  for (let last = -1; last !== hit.size; ) {
    last = hit.size;
    for (const f of flows) if (f.dependsOn.some((id) => hit.has(id))) hit.add(f.id);
  }
  const selected = flows.filter((f) => hit.has(f.id));
  return {
    ids: [...hit].sort(),
    gates: [...new Set(selected.flatMap((f) => f.tests.map((test) => test.gate)))].sort(),
    risk: broad
      ? "R3"
      : selected.some((flow) => flow.risk === "R3")
        ? "R3"
        : selected.some(
              (flow) =>
                flow.risk === "R2" || flow.tests.some((entry) => entry.gate === "real-services"),
            )
          ? "R2"
          : selected.some((flow) => flow.risk === "R1")
            ? "R1"
            : "R0",
    conservative: broad,
  };
}

function caseExecutions(flows, gate) {
  return flows
    .flatMap((flow) => flow.tests)
    .filter((entry) => entry.gate === gate)
    .flatMap((entry) =>
      (entry.projects ?? ["default"]).map((project) => ({
        ...entry,
        project,
        key: entry.id + "@" + project,
      })),
    );
}

export function executedMappings(flows, gate, observed) {
  const expected = caseExecutions(flows, gate);
  const byTest = new Map();
  const identity = (file, title) => JSON.stringify([file, title]);
  for (const { file, title, project } of expected) {
    const key = identity(file, title);
    if (!byTest.has(key)) byTest.set(key, new Set());
    byTest.get(key).add(project);
  }
  for (const { file, title, project } of observed) {
    const projects =
      byTest.get(identity(file, title)) ??
      (browserRoots[gate] &&
        byTest.get(identity(`tests/frontend/${browserRoots[gate]}/${file}`, title)));
    if (projects && !projects.has(project || "default"))
      throw new Error("Unexpected mapped project execution.");
  }
  for (const match of expected) {
    const results = observed.filter(
      ({ file, title, project }) =>
        title === match.title &&
        (file === match.file ||
          (Object.hasOwn(browserProjects, gate) &&
            "tests/frontend/" + browserRoots[gate] + "/" + file === match.file)) &&
        (project || "default") === match.project,
    );
    if (results.length !== 1)
      throw new Error(`Mapped test did not execute exactly once: ${match.key}`);
  }
  return expected.map(({ key }) => key).sort();
}

function dependentSources(files, changed, read) {
  const runtime = new Set(
    files.filter(
      (file) =>
        /^(?:frontend|backend)\/src\/|^packages\//.test(file) && /\.[cm]?[jt]sx?$/.test(file),
    ),
  );
  const manifest = JSON.parse(read("packages/shared/package.json"));
  const shared = new Map(
    Object.entries(manifest.exports).map(([key, value]) => [
      key === "." ? manifest.name : manifest.name + key.slice(1),
      "packages/shared/" + value.replace(/^\.\//, ""),
    ]),
  );
  const reverse = new Map();
  for (const file of runtime) {
    for (const { spec } of importReferences(file, read(file))) {
      if (spec === null) continue;
      const dependency = resolveSource(file, spec, runtime, shared);
      if (!dependency) continue;
      if (!reverse.has(dependency)) reverse.set(dependency, new Set());
      reverse.get(dependency).add(file);
    }
  }
  const impactPaths = new Set(changed);
  for (const file of impactPaths)
    for (const consumer of reverse.get(file) ?? []) impactPaths.add(consumer);
  return [...impactPaths];
}

export function checkRegistryCases(previous, currentCases) {
  for (const entry of previous.flatMap((flow) => flow.tests)) {
    const after = currentCases.get(entry.id);
    if (
      !after ||
      entry.file !== after.file ||
      entry.title !== after.title ||
      entry.gate !== after.gate ||
      (entry.projects ?? []).some((project) => !after.projects?.includes(project))
    )
      throw new Error(`Protected registry case or project removed: ${entry.id}`);
  }
}

export function flowPreflight(root, git, trustedBase = baseline) {
  if (!/^[a-f0-9]{40}$/.test(trustedBase)) throw new Error("Git base must be an exact commit.");
  const raw = (args) =>
    git(...args)
      .split("\0")
      .filter(Boolean);
  git("merge-base", "--is-ancestor", trustedBase, "HEAD");
  const ancestry = [baseline];
  if (trustedBase !== baseline && git("merge-base", baseline, trustedBase) === baseline)
    ancestry.push(trustedBase);
  const files = sourcePaths(raw(["ls-files", "-z", "-co", "--exclude-standard"]));
  const current = files.filter((file) => safeSource(root, file));
  const read = (file) => readFileSync(join(root, file), "utf8");
  const flows = JSON.parse(read(flowFile));
  const count = validateRegistry(flows, current, read);
  const after = new Map(current.filter(testPath).map((path) => [path, read(path)]));
  const currentCases = new Map(
    flows.flatMap((flow) => flow.tests.map((entry) => [entry.id, entry])),
  );
  for (const ref of ancestry) {
    const priorPaths = raw(["ls-tree", "-rz", "--name-only", ref]);
    if (priorPaths.includes(flowFile))
      checkRegistryCases(JSON.parse(git("show", ref + ":" + flowFile)), currentCases);
    const previous = priorPaths.filter(testPath);
    const dirty = new Set(raw(["diff", "--name-only", "-z", ref, "--", "tests"]));
    const before = new Map(
      previous
        .filter((path) => dirty.has(path) || !after.has(path))
        .map((path) => [path, git("show", `${ref}:${path}`)]),
    );
    checkTestDiff(
      before,
      new Map([...after].filter(([path]) => dirty.has(path) || !previous.includes(path))),
    );
  }
  const paths = [
    ...new Set([
      ...raw(["diff", "--no-renames", "--name-only", "-z", trustedBase, "--"]),
      ...raw(["ls-files", "-z", "-o", "--exclude-standard"]),
    ]),
  ].sort();
  const expanded = dependentSources(current, paths, read);
  const result = impact(flows, expanded);
  const expectedCases = Object.fromEntries(
    Object.keys(qualityMinimum).map((gate) => [
      gate,
      caseExecutions(flows, gate)
        .map(({ key }) => key)
        .sort(),
    ]),
  );
  const executionFloors = Object.fromEntries(
    Object.keys(qualityMinimum).map((gate) => [
      gate,
      new Set(
        caseExecutions(flows, gate).map(({ file, title, project }) =>
          JSON.stringify([file, title, project]),
        ),
      ).size,
    ]),
  );
  const hashes = new Map(
    current
      .filter((file) =>
        /^(?:tests\/|frontend\/config\/playwright\/|scripts\/quality\/|\.github\/workflows\/saas-quality\.yml$)/.test(
          file,
        ),
      )
      .map((file) => [file, digest(readFileSync(join(root, file)))]),
  );
  const diff = git("diff", "--no-renames", "--raw", "--no-abbrev", "-z", trustedBase, "--");
  return {
    count,
    ...result,
    changedPaths: paths.length,
    dependentPaths: expanded.length - paths.length,
    contract: {
      base: trustedBase,
      baseTree: git("rev-parse", trustedBase + "^{tree}"),
      registrySha256: hashes.get(flowFile),
      inventorySha256: digest(JSON.stringify([...hashes])),
      diffSha256: digest(diff),
      impact: result,
      expectedCases,
      executionFloors,
    },
  };
}

export function checkDiff(root, base, env) {
  try {
    execFileSync("git", ["diff", "--check", base, "HEAD"], { cwd: root, env, stdio: "ignore" });
    execFileSync("git", ["diff", "--check", "HEAD"], { cwd: root, env, stdio: "ignore" });
  } catch {
    throw new Error("Whitespace or conflict markers in checked commit range/worktree.");
  }
}
