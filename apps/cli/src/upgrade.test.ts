import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, link, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { version } from "../version.json";

const repository = "joshuaManlunas/jomans-vault";
const manifest = `https://raw.githubusercontent.com/${repository}/main/apps/cli/version.json`;
const release = `https://github.com/${repository}/releases/download/v${version}`;
const asset = `jv-${process.platform}-${process.arch}`;
const published = Bun.file(path.resolve(import.meta.dir, "../dist/jv"));
const oldVersion = "0.9.9";
const root = await mkdtemp(path.join(tmpdir(), "jv upgrades "));
const oldBinary = path.join(root, "old-jv");

beforeAll(async () => {
  await Bun.build({
    entrypoints: [path.join(import.meta.dir, "test/upgrade-cli.ts")],
    compile: { outfile: oldBinary },
    plugins: [
      {
        name: "previous release",
        setup(build) {
          build.onLoad({ filter: /\/cli\/version\.json$/u }, () => ({
            contents: JSON.stringify({ version: oldVersion }),
            loader: "json",
          }));
        },
      },
    ],
  });
  await chmod(oldBinary, 0o700);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const run = async (responses: Record<string, Response>, args = ["upgrade"]) => {
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = decodeURIComponent(new URL(request.url).pathname.slice(1));
      requests.push(url);
      return responses[url] ?? new Response(null, { status: 404 });
    },
  });
  try {
    const install = await mkdtemp(path.join(root, "bin-"));
    const binary = path.join(install, "jv");
    await link(oldBinary, binary);
    const before = await stat(binary);
    const options = {
      cwd: root,
      env: {
        HOME: root,
        PATH: "",
        JV_INSTALL_DIR: root,
        JV_VERSION: "v0.1.0",
        FIXTURE_ORIGIN: server.url.origin,
      },
    };
    const child = Bun.spawn([binary, ...args], { ...options, stderr: "pipe" });
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    const installed = Bun.spawnSync([binary, "--version"], options);
    const after = await stat(binary);
    return {
      exitCode,
      stdout,
      stderr,
      requests,
      installed: installed.stdout.toString().trim(),
      unchanged: before.ino === after.ino && before.mtimeMs === after.mtimeMs,
      permissions: after.mode % 0o1000,
      files: await readdir(install),
    };
  } finally {
    await server.stop(true);
  }
};

test.each([oldVersion, "0.9.8"])(
  "jv upgrade leaves the installation untouched with %s on main",
  async (remote) => {
    const result = await run({
      [manifest]: Response.json({ version: remote }),
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("already up to date");
    expect(result.requests).toEqual([manifest]);
    expect(result.unchanged).toBe(true);
    expect(result.installed).toBe(oldVersion);
    expect(result.files).toEqual(["jv"]);
  }
);

test("jv upgrade replaces the running binary with the verified release from main", async () => {
  const digest = new Bun.CryptoHasher("sha256")
    .update(await published.arrayBuffer())
    .digest("hex");
  const location = `https://release-assets.githubusercontent.com/${asset}`;
  const sums = "https://release-assets.githubusercontent.com/SHA256SUMS";
  const result = await run({
    [manifest]: Response.json({ version }),
    [`${release}/SHA256SUMS`]: Response.redirect(sums, 307),
    [sums]: new Response(`${digest}  ${asset}\n`),
    [`${release}/${asset}`]: Response.redirect(location, 302),
    [location]: new Response(published),
  });
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.installed).toBe(version);
  expect(result.unchanged).toBe(false);
  expect(result.permissions).toBe(0o700);
  expect(result.files).toEqual(["jv"]);
}, 20_000);

test.each([
  { name: "off GitHub", location: "https://example.invalid/checksums" },
  { name: "without a location" },
])("jv upgrade rejects redirects $name", async ({ location }) => {
  const result = await run({
    [manifest]: Response.json({ version }),
    [`${release}/SHA256SUMS`]: location
      ? Response.redirect(location, 302)
      : new Response(null, { status: 302 }),
  });
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("Unexpected redirect");
  expect(result.requests).toEqual([manifest, `${release}/SHA256SUMS`]);
  expect(result.unchanged).toBe(true);
});

test.each([
  { name: "missing release", expected: "HTTP 404" },
  { name: "invalid version", remote: "../1", expected: "Invalid jv version" },
  {
    name: "unverified download",
    digest: "0".repeat(64),
    expected: "Checksum mismatch",
  },
  { name: "wrong version", expected: "version check", validDigest: true },
])(
  "jv upgrade keeps the working binary on $name",
  async ({ remote, expected, digest, validDigest }) => {
    const candidate = "#!/bin/sh\necho 1.0.0\n";
    const hash = validDigest
      ? new Bun.CryptoHasher("sha256").update(candidate).digest("hex")
      : digest;
    const result = await run({
      [manifest]: Response.json({ version: remote ?? version }),
      [`${release}/SHA256SUMS`]: hash
        ? new Response(`${hash}  ${asset}\n`)
        : new Response(null, { status: 404 }),
      [`${release}/${asset}`]: new Response(candidate),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(expected);
    expect(result.unchanged).toBe(true);
    expect(result.installed).toBe(oldVersion);
    expect(result.files).toEqual(["jv"]);
  }
);

test.each([
  { args: ["--help"], exit: 0 },
  { args: ["extra"], exit: 2 },
  { args: ["--url", "https://example.com"], exit: 2 },
  { args: ["--", "echo"], exit: 2 },
])("jv upgrade $args stays offline", async ({ args, exit }) => {
  const result = await run({}, ["upgrade", ...args]);
  expect(result.exitCode).toBe(exit);
  expect(result.requests).toEqual([]);
});
