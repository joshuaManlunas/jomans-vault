import { afterEach, expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories) {
    rmSync(directory, { force: true, recursive: true });
  }
  directories.length = 0;
});

const fixture = () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "jv-source-test-"))
  );
  directories.push(root);
  const repo = path.join(root, "source repo");
  const scripts = path.join(repo, "scripts");
  const bin = path.join(root, "bin");
  const home = path.join(root, "home");
  const install = path.join(root, "install dir");
  const log = path.join(root, "commands.log");
  mkdirSync(scripts, { recursive: true });
  mkdirSync(bin);

  const script = path.join(scripts, "install-jv.sh");
  copyFileSync(new URL("../scripts/install-jv.sh", import.meta.url), script);
  writeFileSync(
    path.join(bin, "bun"),
    String.raw`#!/bin/sh
set -eu
printf '%s|%s\n' "$PWD" "$*" >> "$FAKE_LOG"
case "$*" in
    'install --frozen-lockfile') ;;
    'run build:cli')
        mkdir -p apps/cli/dist
        cat > apps/cli/dist/jv <<'JV'
#!/bin/sh
printf '%s|%s\n' "$0" "$*" >> "$FAKE_LOG"
[ "$*" = help ] || exit 1
printf 'fake help\n'
JV
        [ "$FAKE_FAIL_BUILD" != 1 ]
        ;;
    *) exit 2 ;;
esac
`,
    { mode: 0o755 }
  );

  const run = (overrides: Record<string, string> = {}) => {
    const result = Bun.spawnSync([script], {
      cwd: root,
      env: {
        HOME: home,
        JV_INSTALL_DIR: install,
        PATH: `${bin}:/usr/bin:/bin`,
        FAKE_LOG: log,
        FAKE_FAIL_BUILD: "0",
        ...overrides,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  };
  return { home, install, log, repo, run };
};

test.each([{ useDefault: false }, { useDefault: true }])(
  "source install with default directory: $useDefault",
  ({ useDefault }) => {
    const context = fixture();
    const install = useDefault
      ? path.join(context.home, ".local/bin")
      : context.install;
    const result = context.run({ JV_INSTALL_DIR: useDefault ? "" : install });
    const installed = path.join(install, "jv");

    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(
      `Installed jv to ${installed}\n${install} is not on your PATH. Add it with: export PATH="${install}:$PATH"\n`
    );
    expect(statSync(installed).mode % 0o1000).toBe(0o755);
    expect(readFileSync(context.log, "utf-8")).toBe(
      `${context.repo}|install --frozen-lockfile\n${context.repo}|run build:cli\n${installed}|help\n`
    );
  }
);

test("source install fails with a Bun installation hint when bun is missing", () => {
  const context = fixture();
  const result = context.run({ PATH: "" });

  expect(result.code).toBe(1);
  expect(result.stderr).toContain("https://bun.sh");
  expect(existsSync(context.install)).toBe(false);
});

test("source install preserves an existing jv when the build fails", () => {
  const context = fixture();
  mkdirSync(context.install);
  const installed = path.join(context.install, "jv");
  writeFileSync(installed, "existing jv");
  const result = context.run({ FAKE_FAIL_BUILD: "1" });

  expect(result.code).toBe(1);
  expect(result.stderr).toContain("failed to build jv");
  expect(readFileSync(installed, "utf-8")).toBe("existing jv");
});

test("source install refuses a directory at the jv destination", () => {
  const context = fixture();
  const destination = path.join(context.install, "jv");
  mkdirSync(destination, { recursive: true });
  const result = context.run();

  expect(result.code).toBe(1);
  expect(result.stderr).toContain(
    "jv is a directory; remove it or choose another JV_INSTALL_DIR"
  );
  expect(readdirSync(destination)).toEqual([]);
});
