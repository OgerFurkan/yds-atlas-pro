import { qualityMinimum } from "./flow-policy.mjs";

export function requireEvidence(condition, code) {
  if (!condition) throw new Error(code);
}

export const sha40 = (value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
export const sha64 = (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const caseKey = /^F\d{2}\.\d{2}@[a-z][a-z0-9-]*$/;
const unique = (entries, check) =>
  Array.isArray(entries) && entries.every(check) && new Set(entries).size === entries.length;

export function checkScope(scope, plan, protectedBase) {
  requireEvidence(
    scope?.candidate === plan.commit &&
      scope.tree === plan.tree &&
      scope.lock === plan.lock &&
      scope.sourceFingerprint === plan.sourceFingerprint &&
      scope.base === protectedBase &&
      sha40(scope.base) &&
      sha40(scope.baseTree) &&
      scope.base !== scope.candidate &&
      [scope.registrySha256, scope.inventorySha256, scope.diffSha256].every(sha64),
    "UNVERIFIED_SCOPE",
  );
  const { impact, expectedCases, executionFloors } = scope;
  requireEvidence(
    /^R[0-3]$/.test(impact?.risk) &&
      typeof impact.conservative === "boolean" &&
      unique(impact.ids, (id) => /^F\d{2}$/.test(id)) &&
      unique(impact.gates, (gate) => Object.hasOwn(qualityMinimum, gate)) &&
      (!impact.conservative || impact.risk === "R3"),
    "UNVERIFIED_IMPACT",
  );
  const gates = Object.keys(qualityMinimum);
  requireEvidence(
    expectedCases &&
      Object.keys(expectedCases).length === gates.length &&
      gates.every((gate) => unique(expectedCases[gate], (key) => caseKey.test(key))) &&
      new Set(Object.values(expectedCases).flat()).size ===
        Object.values(expectedCases).flat().length &&
      Object.keys(executionFloors ?? {}).length === gates.length &&
      gates.every(
        (gate) =>
          Number.isSafeInteger(executionFloors[gate]) &&
          executionFloors[gate] >= Number(expectedCases[gate].length > 0) &&
          executionFloors[gate] <= expectedCases[gate].length,
      ) &&
      expectedCases["real-services"].length > 0 &&
      gates.some((gate) => gate !== "real-services" && expectedCases[gate].length > 0),
    "INVALID_REQUIRED_CASES",
  );
  const floor = plan.migration.change ? 3 : impact.gates.includes("real-services") ? 2 : 0;
  requireEvidence(
    plan.risk === impact.risk && Number(impact.risk[1]) >= floor,
    "RELEASE_RISK_MISMATCH",
  );
}

export function checkObservedCases(steps, must, scope) {
  for (const name of must.filter((gate) => Object.hasOwn(qualityMinimum, gate))) {
    const expected = new Set(scope.expectedCases[name]);
    const row = steps.get(name);
    requireEvidence(
      unique(row.caseExecutions, (key) => expected.has(key)) &&
        row.caseExecutions.length === expected.size &&
        row.executed >= scope.executionFloors[name],
      "CASE_EXECUTION_MISMATCH",
    );
  }
}
