import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const script = path.resolve(import.meta.dir, "../scripts/cli-version.ts");
const manifest = "apps/cli/version.json";
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
  directories.length = 0;
});

const fixture = () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "jv-version-"));
  directories.push(cwd);
  const env = {
    HOME: cwd,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, env, encoding: "utf-8" }).trim();
  const write = (name: string, text = "change") => {
    const file = path.join(cwd, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  };
  git("init", "--initial-branch=main", "--quiet");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Release test");
  write(manifest, '{"version":"1.0.9"}');
  const base = commit();
  const run = (mode: "bump" | "check", number = 31) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync(
      [process.execPath, script, mode, base, "HEAD", String(number)],
      { cwd, env }
    );
    return {
      exitCode,
      output: stdout.toString().trim(),
      error: stderr.toString(),
    };
  };
  return {
    base,
    commit,
    git,
    read: () => JSON.parse(readFileSync(path.join(cwd, manifest), "utf-8")),
    run,
    write,
  };
};

test.each([
  "apps/cli/src/run.ts",
  "apps/cli/scripts/build-release.ts",
  "packages/api/src/reserved-env.ts",
  "bun.lock",
  "install.sh",
  "scripts/install-jv.sh",
])("a PR changing %s bumps the patch just once", (file) => {
  const repo = fixture();
  repo.write(file);
  repo.commit();
  expect(repo.run("check").exitCode).toBe(1);
  expect(repo.run("bump").output).toBe("1.0.10");
  expect(repo.read()).toEqual({ version: "1.0.10", pullRequest: 31 });
  repo.commit();
  expect(repo.run("bump")).toEqual({ exitCode: 0, output: "", error: "" });
  expect(repo.run("check").output).toBe("v1.0.10");
});

test("docs, tests and unrelated app changes neither bump nor release jv", () => {
  const repo = fixture();
  repo.write("apps/fumadocs/content/docs/cli.mdx");
  repo.write("apps/web/src/index.ts");
  repo.write("apps/cli/src/run.test.ts");
  repo.write("apps/cli/src/test/harness.ts");
  repo.commit();
  for (const mode of ["check", "bump"] as const) {
    expect(repo.run(mode)).toEqual({ exitCode: 0, output: "", error: "" });
  }
  expect(repo.git("status", "--porcelain")).toBe("");
});

test("a deliberate minor version takes precedence over a patch", () => {
  const repo = fixture();
  repo.write("install.sh");
  repo.write(manifest, '{"version":"1.1.0"}');
  repo.commit();
  expect(repo.run("bump").output).toBe("");
  expect(repo.run("check").output).toBe("v1.1.0");
  expect(repo.read()).toEqual({ version: "1.1.0" });
});

test("removing the last CLI change also undoes this PR's bump", () => {
  const repo = fixture();
  repo.write("install.sh");
  repo.commit();
  repo.run("bump");
  repo.commit();
  repo.git("rm", "install.sh");
  repo.commit();
  expect(repo.run("bump").output).toBe("1.0.9");
  expect(repo.read()).toEqual({ version: "1.0.9" });
});

test("parallel PRs cannot silently merge two changes under the same version", () => {
  const repo = fixture();
  for (const number of [31, 32]) {
    repo.git("switch", "-qc", `pr-${number}`, repo.base);
    repo.write(`apps/cli/src/feature-${number}.ts`);
    repo.commit();
    expect(repo.run("bump", number).output).toBe("1.0.10");
    repo.commit();
  }
  expect(() => repo.git("merge", "--no-edit", "pr-31")).toThrow();
  expect(repo.git("diff", "--name-only", "--diff-filter=U")).toBe(manifest);
});
