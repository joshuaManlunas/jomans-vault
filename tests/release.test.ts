import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const workflow = readFileSync(
  new URL("../.github/workflows/release.yml", import.meta.url),
  "utf-8"
);
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories) {
    rmSync(directory, { force: true, recursive: true });
  }
  directories.length = 0;
});

const fixture = () => {
  const directory = mkdtempSync(path.join(tmpdir(), "jv-release-test-"));
  directories.push(directory);
  return directory;
};

const runBlock = (name: string): string => {
  const step = workflow
    .split(`      - name: ${name}\n`)[1]
    ?.split("\n      - ")[0];
  const block = step?.split("        run: |\n")[1];
  if (!block) {
    throw new Error(`Missing workflow run block: ${name}`);
  }
  return block
    .split("\n")
    .map((line) => line.slice(10))
    .join("\n");
};

const git = (cwd: string, ...args: string[]): string => {
  const result = Bun.spawnSync(["git", ...args], { cwd });
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.toString());
  }
  return result.stdout.toString().trim();
};

test.each(["main", "unmerged", "missing origin"])(
  "release main guard checks %s",
  (source) => {
    const root = fixture();
    const origin = path.join(root, "origin.git");
    const repo = path.join(root, "repo");
    git(root, "init", "--bare", origin);
    git(root, "init", "--initial-branch=main", repo);
    git(repo, "config", "user.name", "Release test");
    git(repo, "config", "user.email", "release-test@example.invalid");
    git(repo, "commit", "--allow-empty", "-m", "main commit");
    const main = git(repo, "rev-parse", "HEAD");
    git(repo, "remote", "add", "origin", origin);
    git(repo, "push", "origin", "main");
    git(repo, "commit", "--allow-empty", "-m", "unmerged commit");
    const unmerged = git(repo, "rev-parse", "HEAD");
    if (source === "missing origin") {
      git(repo, "remote", "set-url", "origin", path.join(root, "missing"));
    }

    const result = Bun.spawnSync(
      ["bash", "-e", "-o", "pipefail", "-c", runBlock("Verify tag is on main")],
      {
        cwd: repo,
        env: {
          ...process.env,
          GITHUB_SHA: source === "unmerged" ? unmerged : main,
        },
      }
    );
    expect(result.exitCode).toBe(source === "main" ? 0 : 1);
    if (source !== "main") {
      expect(result.stderr.toString()).toContain(
        source === "unmerged" ? "tag is not on main" : "failed to fetch main"
      );
    }
  }
);

test.each(["v1.2.3", "v1.2.3-rc.1"])(
  "release publishes %s with the appropriate prerelease status",
  (tag) => {
    const root = fixture();
    const gh = path.join(root, "gh");
    const log = path.join(root, "gh.log");
    writeFileSync(gh, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$GH_LOG"\n');
    chmodSync(gh, 0o755);
    const result = Bun.spawnSync(
      [
        "bash",
        "-e",
        "-o",
        "pipefail",
        "-c",
        runBlock("Create draft with all assets, then publish"),
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          PATH: `${root}:${process.env.PATH}`,
          GH_LOG: log,
          GITHUB_REPOSITORY: "example/vault",
          TAG: tag,
        },
      }
    );
    expect(result.exitCode).toBe(0);
    const calls = readFileSync(log, "utf-8").trim().split("\n");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain(`release create ${tag} `);
    expect(calls[0]).toContain("--verify-tag");
    expect(calls[0]).toContain("--draft");
    expect(calls[0]?.includes("--prerelease")).toBe(tag.includes("-"));
    expect(calls[0]).toContain(
      "jv-darwin-arm64 jv-darwin-x64 jv-linux-x64 jv-linux-arm64 varlock-plugin.cjs SHA256SUMS"
    );
    expect(calls[1]).toBe(
      `release edit ${tag} --repo example/vault --draft=false`
    );
  }
);
