import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { verifyRelease } from "./release-policy.mjs";

try {
  const [target, operation, bundlePath, trustPath, pinnedTrustHash, output, ...rest] =
    process.argv.slice(2);
  if (!output || rest.length || !/^[a-f0-9]{64}$/.test(pinnedTrustHash))
    throw new Error(
      "Usage: verify-release <staging|prod> <operation> <bundle.json> <trusted-policy.json> <trusted-policy-sha256> <new-receipt.json>",
    );
  const trusted = readFileSync(trustPath);
  if (createHash("sha256").update(trusted).digest("hex") !== pinnedTrustHash)
    throw new Error("TRUST_POLICY_MISMATCH");
  const trust = JSON.parse(trusted);
  const result = verifyRelease(JSON.parse(readFileSync(bundlePath, "utf8")), {
    target,
    operation,
    trust,
  });
  writeFileSync(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log("PASS evidence validated; authorization NONE; no provider operation ran.");
} catch (error) {
  console.error(
    /^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : "RELEASE_VALIDATION_BLOCKED",
  );
  process.exitCode = 1;
}
