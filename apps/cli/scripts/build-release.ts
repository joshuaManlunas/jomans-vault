import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

const cliDirectory = path.resolve(import.meta.dir, "..");
const releaseDirectory = path.join(cliDirectory, "release");
const platforms = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"];
const assets = platforms.map((platform) => `jv-${platform}`);
assets.push("varlock-plugin.cjs");

let step = "prepare release directory";
try {
  await rm(releaseDirectory, { force: true, recursive: true });
  await mkdir(releaseDirectory);

  for (const platform of platforms) {
    step = `build jv-${platform}`;
    const result = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "--compile",
        `--target=bun-${platform}`,
        "src/index.ts",
        "--outfile",
        `release/jv-${platform}`,
      ],
      { cwd: cliDirectory, stdout: "inherit", stderr: "inherit" }
    );
    if (result.exitCode !== 0) {
      throw new Error(`exited with code ${result.exitCode}`);
    }
  }

  step = "build varlock-plugin.cjs";
  const plugin = Bun.spawnSync(
    [
      process.execPath,
      "build",
      "src/varlock-plugin.ts",
      "--target",
      "node",
      "--format",
      "cjs",
      "--external",
      "varlock/plugin-lib",
      "--outfile",
      "release/varlock-plugin.cjs",
    ],
    { cwd: cliDirectory, stdout: "inherit", stderr: "inherit" }
  );
  if (plugin.exitCode !== 0) {
    throw new Error(`exited with code ${plugin.exitCode}`);
  }

  step = "write SHA256SUMS";
  const checksums = await Promise.all(
    assets.toSorted().map(async (asset) => {
      const hasher = new Bun.CryptoHasher("sha256");
      hasher.update(
        await Bun.file(path.join(releaseDirectory, asset)).arrayBuffer()
      );
      return `${hasher.digest("hex")}  ${asset}\n`;
    })
  );
  await Bun.write(
    path.join(releaseDirectory, "SHA256SUMS"),
    checksums.join("")
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Release ${step} failed: ${message}\n`);
  process.exit(1);
}
