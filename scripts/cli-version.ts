import { execFileSync } from "node:child_process";

import { parseCliManifest } from "../apps/cli/src/version";

const manifest = "apps/cli/version.json";
const inputs = new Set([
  "apps/cli/package.json",
  "apps/cli/tsconfig.json",
  "bun.lock",
  "bunfig.toml",
  "install.sh",
  "package.json",
  "packages/api/package.json",
  "packages/api/src/reserved-env.ts",
  "packages/config/tsconfig.base.json",
  "scripts/install-jv.sh",
  "tsconfig.json",
  "turbo.json",
]);

const affectsCli = (file: string) =>
  inputs.has(file) ||
  file.startsWith("apps/cli/scripts/") ||
  (file.startsWith("apps/cli/src/") &&
    !file.startsWith("apps/cli/src/test/") &&
    !file.endsWith(".test.ts"));

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8" });

const readManifest = (ref: string) => {
  if (!git("ls-tree", ref, "--", manifest)) {
    return;
  }
  return parseCliManifest(JSON.parse(git("show", `${ref}:${manifest}`)));
};

const writeManifest = async (data: ReturnType<typeof parseCliManifest>) => {
  await Bun.write(manifest, `${JSON.stringify(data, null, 2)}\n`);
  console.info(data.version);
};

const parseArgs = () => {
  const [mode, base, head, number] = process.argv.slice(2);
  if (!(base && head) || (mode !== "bump" && mode !== "check")) {
    throw new Error(
      "Usage: bun scripts/cli-version.ts <bump|check> <base> <head> [PR number]"
    );
  }
  const pullRequest = Number(number);
  if (
    mode === "bump" &&
    (!Number.isSafeInteger(pullRequest) || pullRequest < 1)
  ) {
    throw new Error("A positive PR number is required.");
  }
  return { mode, base, head, pullRequest };
};

const main = async () => {
  const { mode, base, head, pullRequest } = parseArgs();
  const files = git(
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    `${base}...${head}`,
    "--"
  ).split("\0");
  const changed = files.some(affectsCli);
  if (!(changed || files.includes(manifest))) {
    return;
  }

  const previous = readManifest(base);
  const proposed = readManifest(head);
  if (!changed && proposed?.version === previous?.version) {
    return;
  }
  const newer =
    proposed &&
    (!previous || Bun.semver.order(proposed.version, previous.version) > 0);
  if (mode === "check") {
    if (!newer) {
      throw new Error(
        "This change needs a newer jv version. Wait for the version bot or run bun scripts/cli-version.ts bump origin/main HEAD <PR number>."
      );
    }
    console.info(`v${proposed.version}`);
    return;
  }

  if (!previous) {
    throw new Error("A base version is required.");
  }
  // Distinct PRs based on the same version must not merge identical bumps
  // silently. Record the PR alongside the version to surface that conflict.
  if (changed && !newer) {
    const [major, minor, patch] = previous.version.split(".");
    const version = `${major}.${minor}.${Number(patch) + 1}`;
    await writeManifest(parseCliManifest({ version, pullRequest }));
  } else if (!changed && proposed?.pullRequest === pullRequest) {
    // An update removed the last CLI change from this PR.
    await writeManifest(previous);
  }
};

await main();
