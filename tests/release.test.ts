import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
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
    writeFileSync(
      gh,
      `#!/bin/sh
printf "%s\\n" "$*" >> "$GH_LOG"
if [ "$2" = view ]; then echo 42; fi
`
    );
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
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain(`release create ${tag} `);
    expect(calls[0]).toContain("--verify-tag");
    expect(calls[0]).toContain("--draft");
    expect(calls[0]?.includes("--prerelease")).toBe(tag.includes("-"));
    expect(calls[0]).toContain(
      "jv-darwin-arm64 jv-darwin-x64 jv-linux-x64 jv-linux-arm64 varlock-plugin.cjs SHA256SUMS"
    );
    expect(calls[1]).toContain(`release view ${tag} --repo example/vault`);
    expect(calls[2]).toContain(
      "api --method PATCH repos/example/vault/releases/42"
    );
    expect(calls[2]).toContain("-F draft=false");
    expect(calls[2]).toContain(
      `-f make_latest=${tag.includes("-") ? "false" : "legacy"}`
    );
  }
);

const shell = (
  name: string,
  cwd: string,
  env: Record<string, string>
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync(["bash", "-e", "-o", "pipefail", "-c", runBlock(name)], {
    cwd,
    env: { ...process.env, PATH: `${cwd}:${process.env.PATH}`, ...env },
  });

const executable = (file: string, body: string): void => {
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
};

test.each([
  { expected: 0, name: "matching", event: "push" },
  { expected: 1, name: "non-push caller", event: "pull_request" },
  { expected: 1, name: "non-main caller", ref: "refs/heads/topic" },
  { expected: 1, name: "tag unlike the manifest", tag: "v1.0.2" },
  { expected: 1, name: "binary unlike the manifest", binary: "1.0.0" },
])(
  "automatic release version check: $name",
  ({ expected, event, ref, tag, binary }) => {
    const root = fixture();
    mkdirSync(path.join(root, "apps/cli/release"), { recursive: true });
    writeFileSync(
      path.join(root, "apps/cli/version.json"),
      '{"version":"1.0.1"}'
    );
    executable(
      path.join(root, "apps/cli/release/jv-linux-x64"),
      `echo ${binary ?? "1.0.1"}`
    );
    const result = shell("Verify automatic release version", root, {
      GITHUB_EVENT_NAME: event ?? "push",
      GITHUB_REF: ref ?? "refs/heads/main",
      TAG: tag ?? "v1.0.1",
    });
    expect(result.exitCode).toBe(expected);
  }
);

const releaseSteps = [
  "Refuse an existing release, including drafts",
  "Create the version tag on the checked commit",
  "Create draft with all assets, then publish",
];

test.each([
  { name: "new version", created: true, published: true },
  { name: "retry after tagging", refs: "commit abc", published: true },
  { name: "retry after publishing", refs: "commit abc", releases: "false" },
  { name: "published release missing its tag", releases: "false", fails: true },
  { name: "annotated tag on the commit", refs: "tag obj", published: true },
  { name: "tag on another commit", refs: "commit def", fails: true },
  { name: "leftover draft", releases: "true", fails: true },
  {
    name: "missing draft after upload",
    refs: "commit abc",
    noDraft: true,
    fails: true,
  },
])(
  "automatic release: $name",
  ({ refs, releases, created, published, fails, noDraft }) => {
    const root = fixture();
    const log = path.join(root, "gh.log");
    const output = path.join(root, "output");
    writeFileSync(log, "");
    writeFileSync(output, "");
    writeFileSync(
      path.join(root, "releases"),
      releases ? `v1.0.1 ${releases}\n` : "v1.0.10 false\n"
    );
    writeFileSync(
      path.join(root, "refs"),
      `refs/tags/v1.0.10 commit def\n${refs ? `refs/tags/v1.0.1 ${refs}\n` : ""}`
    );
    executable(
      path.join(root, "gh"),
      `echo "$*" >> gh.log
case "$*" in
  *"/releases "*) cat releases ;;
  *matching-refs*) cat refs ;;
  *git/tags/obj*) echo abc ;;
  "release view "*) echo "${noDraft ? "" : "42"}" ;;
esac`
    );
    const env = {
      AUTO: "true",
      GITHUB_OUTPUT: output,
      GITHUB_REPOSITORY: "example/vault",
      GITHUB_SHA: "abc",
      TAG: "v1.0.1",
    };
    let exitCode = 0;
    for (const step of releaseSteps) {
      // Mirrors the publish step's `if:` on the earlier step's output.
      const released = readFileSync(output, "utf-8").includes("published=true");
      const skipped = step === releaseSteps[2] && released;
      if (exitCode === 0 && !skipped) {
        ({ exitCode } = shell(step, root, {
          ...env,
          PUBLISHED: String(released),
        }));
      }
    }
    const calls = readFileSync(log, "utf-8");
    expect(exitCode).toBe(fails ? 1 : 0);
    expect(
      calls.includes(
        "api repos/example/vault/git/refs -f ref=refs/tags/v1.0.1 -f sha=abc"
      )
    ).toBe(Boolean(created));
    expect(calls.includes("release create")).toBe(
      Boolean(published || noDraft)
    );
    expect(calls.includes("-F draft=false -f make_latest=legacy")).toBe(
      Boolean(published)
    );
  }
);
