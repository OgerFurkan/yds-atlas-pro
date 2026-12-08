import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { syntheticEnv } from "./run-policy.mjs";

const images = [
  {
    tag: "postgres:17.11",
    manifest: "ff87138949ad9a46f32ff23bd6852b52ce024a13dffe9b4087be98292cdd3b4f",
    config: "eb0fb2377534e65aad04f37838956b3dfb888e1a3dd3c1acf957bc6557eb6c7d",
  },
  {
    tag: "supabase/gotrue:v2.197.0",
    manifest: "1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b",
    config: "1181bff5ba4ce440013a63cef9f4cf13024c432d705c9b1fbc9e5b949e852f48",
  },
  {
    tag: "postgrest/postgrest:v16.5",
    manifest: "1347d7552b88f17832912c06afbf7c43209af6eeeb60834b04aae12c9bd9d5cc",
    config: "f9bffe857637b7f388451218ce8f10d8718b91952a4585c79a9f3c7c701df508",
  },
];

export function matchesFixtureImages(ids) {
  return (
    Array.isArray(ids) &&
    ids.length === images.length &&
    images.every(({ manifest, config }, i) => [manifest, config].includes(ids[i]))
  );
}

export function isLocalDockerSocket(resolvedPath, metadata) {
  return (
    ["/run/docker.sock", "/var/run/docker.sock"].includes(resolvedPath) &&
    metadata.isSocket() &&
    metadata.uid === 0
  );
}

function prepareFixtureImages() {
  if (
    process.env.GITHUB_ACTIONS !== "true" ||
    process.env.RUNNER_ENVIRONMENT !== "github-hosted" ||
    process.env.GITHUB_REPOSITORY !== "OgerFurkan/yds-atlas-pro" ||
    process.platform !== "linux" ||
    process.arch !== "x64" ||
    process.env.DOCKER_HOST ||
    process.env.DOCKER_CONTEXT
  )
    throw new Error("Pinned fixture pulls require the standard repository Linux runner.");
  const socket = "/var/run/docker.sock";
  // Ubuntu's /var/run directory points to /run. lstat still rejects a symlink in the socket itself.
  const metadata = lstatSync(socket);
  if (!isLocalDockerSocket(realpathSync(socket), metadata))
    throw new Error("Fixture Docker socket is not local and root-owned.");
  const docker = (...args) =>
    execFileSync("docker", ["--context", "default", ...args], {
      encoding: "utf8",
      timeout: 120_000,
      env: syntheticEnv(process.env),
    }).trim();
  if (
    docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}") !== "unix://" + socket ||
    docker("info", "--format", "{{.OSType}}") !== "linux"
  )
    throw new Error("Unexpected fixture Docker daemon.");
  const ids = [];
  for (const { tag, manifest } of images) {
    const ref = `${tag}@sha256:${manifest}`;
    docker("pull", "--platform", "linux/amd64", ref);
    docker("tag", ref, tag);
    ids.push(docker("image", "inspect", "--format", "{{.Id}}", tag).replace(/^sha256:/, ""));
  }
  if (!matchesFixtureImages(ids)) throw new Error("Linux fixture images differ from their pins.");
  console.log(JSON.stringify({ status: "PASS", platform: "linux/amd64", images: ids }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))
  prepareFixtureImages();
