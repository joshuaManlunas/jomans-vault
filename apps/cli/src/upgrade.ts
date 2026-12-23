import { chmod, mkdtemp, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import { version } from "../version.json";
import { parseCliManifest } from "./version";

const repository = "joshuaManlunas/jomans-vault";
const manifestUrl = `https://raw.githubusercontent.com/${repository}/main/apps/cli/version.json`;
const releases = `https://github.com/${repository}/releases/download`;
const checksum = /^[a-f0-9]{64}$/u;
const whitespace = /\s+/u;

const request = async (url: string | URL, signal: AbortSignal) => {
  try {
    return await fetch(url, {
      redirect: "manual",
      signal,
      tls: { rejectUnauthorized: true },
    });
  } catch {
    throw new Error(
      "Could not reach GitHub to upgrade jv. Check your connection and try again."
    );
  }
};

const mainVersion = async (): Promise<string> => {
  const response = await request(manifestUrl, AbortSignal.timeout(15_000));
  if (!response.ok) {
    throw new Error(`Could not check jv on main (HTTP ${response.status}).`);
  }
  return parseCliManifest(await response.json()).version;
};

const releaseFile = async (target: string, file: string) => {
  const signal = AbortSignal.timeout(180_000);
  let response = await request(`${releases}/v${target}/${file}`, signal);
  // GitHub redirects release downloads to a signed HTTPS asset URL.
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = URL.parse(response.headers.get("location") ?? "");
    if (location?.origin !== "https://release-assets.githubusercontent.com") {
      throw new Error("Unexpected redirect from GitHub while downloading jv.");
    }
    response = await request(location, signal);
  }
  if (!response.ok) {
    throw new Error(
      `Could not download ${file} for jv ${target} (HTTP ${response.status}). Retry after the release is published.`
    );
  }
  return response;
};

const download = async (target: string, candidate: string) => {
  const asset = `jv-${process.platform}-${process.arch}`;
  const response = await releaseFile(target, "SHA256SUMS");
  const sums = await response.text();
  const entries = sums
    .split("\n")
    .map((line) => line.trim().split(whitespace))
    .filter(([, name]) => name === asset);
  const expected = entries[0]?.[0];
  if (
    entries.length !== 1 ||
    entries[0]?.length !== 2 ||
    !expected ||
    !checksum.test(expected)
  ) {
    throw new Error(`Missing or invalid checksum for ${asset}.`);
  }
  await Bun.write(candidate, await releaseFile(target, asset));
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(candidate).stream()) {
    hasher.update(chunk);
  }
  if (hasher.digest("hex") !== expected) {
    throw new Error(`Checksum mismatch for ${asset}.`);
  }
};

export const upgrade = async (): Promise<number> => {
  // In a source invocation process.execPath is Bun itself.
  if (!Bun.isStandaloneExecutable) {
    throw new Error("Run jv upgrade from an installed jv binary.");
  }
  const executable = process.execPath;
  const original = await stat(executable);
  const target = await mainVersion();
  if (Bun.semver.order(version, target) >= 0) {
    console.info(`jv ${version} is already up to date.`);
    return 0;
  }

  console.error(`Upgrading jv from ${version} to ${target}…`);
  const staging = await mkdtemp(path.join(path.dirname(executable), ".jv-"));
  try {
    const candidate = path.join(staging, "jv");
    await download(target, candidate);
    // Keep the installed access permissions without copying special mode bits.
    await chmod(candidate, original.mode % 0o1000);
    const result = Bun.spawnSync([candidate, "--version"], {
      cwd: staging,
      env: {},
      timeout: 10_000,
    });
    if (result.exitCode !== 0 || result.stdout.toString().trim() !== target) {
      throw new Error(`Downloaded jv failed its version check for ${target}.`);
    }
    const current = await stat(executable);
    if (
      current.dev !== original.dev ||
      current.ino !== original.ino ||
      current.mtimeMs !== original.mtimeMs
    ) {
      throw new Error("The installed jv changed during the upgrade. Retry.");
    }
    await rename(candidate, executable);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  console.info(`Upgraded jv to ${target}.`);
  return 0;
};
