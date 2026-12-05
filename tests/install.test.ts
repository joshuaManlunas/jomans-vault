import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const script = readFileSync(new URL("../install.sh", import.meta.url));
const latest =
  "https://github.com/joshuaManlunas/jomans-vault/releases/latest/download";
const assets = [
  "jv-darwin-arm64",
  "jv-darwin-x64",
  "jv-linux-x64",
  "jv-linux-arm64",
];
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories) {
    rmSync(directory, { force: true, recursive: true });
  }
  directories.length = 0;
});

const fixture = () => {
  const root = mkdtempSync(path.join(tmpdir(), "jv-install-test-"));
  directories.push(root);
  const bin = path.join(root, "bin");
  const files = path.join(root, "fixtures");
  const install = path.join(root, "install dir");
  const temp = path.join(root, "tmp");
  const home = path.join(root, "home");
  for (const directory of [bin, files, temp, home]) {
    mkdirSync(directory);
  }
  const executable = (name: string, content: string) => {
    const file = path.join(bin, name);
    writeFileSync(file, content);
    chmodSync(file, 0o755);
  };
  executable(
    "uname",
    '#!/bin/sh\ncase "$1" in -s) printf "%s\\n" "$FAKE_UNAME_S" ;; -m) printf "%s\\n" "$FAKE_UNAME_M" ;; esac\n'
  );
  executable(
    "curl",
    `#!/bin/sh
set -eu
while [ "$#" -gt 0 ]; do
    case "$1" in
        -fsSL|--tlsv1.2) shift ;;
        --proto|--proto-redir) [ "$2" = '=https' ]; shift 2 ;;
        -o) output=$2; shift 2 ;;
        *) url=$1; shift ;;
    esac
done
printf '%s\\n' "$url" >> "$FAKE_CURL_LOG"
asset=\${url##*/}
case " \${FAKE_CURL_FAIL:-} " in *" $asset "*) exit 22 ;; esac
[ -f "$FAKE_CURL_FILES/$asset" ] || exit 22
cp "$FAKE_CURL_FILES/$asset" "$output"
`
  );
  const checksums: string[] = [];
  for (const asset of assets) {
    const content = `#!/bin/sh\nprintf '%s\\n' '${asset}'\n`;
    writeFileSync(path.join(files, asset), content);
    const hash = new Bun.CryptoHasher("sha256").update(content).digest("hex");
    checksums.push(`${hash}  ${asset}\n`);
  }
  writeFileSync(path.join(files, "SHA256SUMS"), checksums.join(""));
  const log = path.join(root, "curl.log");
  writeFileSync(log, "");
  const env = {
    HOME: home,
    JV_INSTALL_DIR: install,
    TMPDIR: temp,
    PATH: `${bin}:/usr/bin:/bin`,
    FAKE_UNAME_S: "Darwin",
    FAKE_UNAME_M: "arm64",
    FAKE_CURL_FILES: files,
    FAKE_CURL_LOG: log,
  };
  const run = (overrides: Record<string, string> = {}) => {
    const result = Bun.spawnSync(["sh"], {
      env: { ...env, ...overrides },
      stdin: script,
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
      urls: readFileSync(log, "utf-8").trim().split("\n").filter(Boolean),
    };
  };
  return { env, files, install, temp, run };
};

test.each([
  ["Darwin", "arm64", "jv-darwin-arm64"],
  ["Darwin", "x86_64", "jv-darwin-x64"],
  ["Linux", "x86_64", "jv-linux-x64"],
  ["Linux", "aarch64", "jv-linux-arm64"],
  ["Linux", "arm64", "jv-linux-arm64"],
  ["Linux", "amd64", "jv-linux-x64"],
])("install selects %s/%s as %s", (system, machine, asset) => {
  const context = fixture();
  const result = context.run({ FAKE_UNAME_S: system, FAKE_UNAME_M: machine });
  expect(result.code).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).toContain(`Installed jv to ${context.install}/jv\n`);
  expect(result.urls).toEqual([`${latest}/${asset}`, `${latest}/SHA256SUMS`]);
  const installed = path.join(context.install, "jv");
  expect(statSync(installed).mode % 0o1000).toBe(0o755);
  const binary = Bun.spawnSync([installed]);
  expect(binary.exitCode).toBe(0);
  expect(binary.stdout.toString()).toBe(`${asset}\n`);
  expect(readdirSync(context.temp)).toEqual([]);
});

test.each([
  ["MINGW64_NT-10.0", "x86_64"],
  ["Linux", "i686"],
  ["FreeBSD", "amd64"],
])(
  "install refuses unsupported %s/%s before downloading",
  (system, machine) => {
    const context = fixture();
    const result = context.run({ FAKE_UNAME_S: system, FAKE_UNAME_M: machine });
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      `jv install: unsupported platform ${system}/${machine}; supported: darwin-arm64, darwin-x64, linux-x64, linux-arm64\n`
    );
    expect(result.urls).toEqual([]);
    expect(existsSync(context.install)).toBe(false);
    expect(readdirSync(context.temp)).toEqual([]);
  }
);

test.each([
  ["mismatch", "checksum mismatch for jv-darwin-arm64"],
  ["missing", "no checksum for jv-darwin-arm64"],
  ["binary download", `failed to download ${latest}/jv-darwin-arm64`],
  ["checksum download", `failed to download ${latest}/SHA256SUMS`],
])("install refusal preserves an existing binary: %s", (reason, message) => {
  const context = fixture();
  mkdirSync(context.install);
  const installed = path.join(context.install, "jv");
  writeFileSync(installed, "old");
  if (reason === "mismatch") {
    writeFileSync(path.join(context.files, "jv-darwin-arm64"), "tampered");
  }
  if (reason === "missing") {
    writeFileSync(
      path.join(context.files, "SHA256SUMS"),
      `${"0".repeat(64)}  jv-darwin-arm64-extra\n`
    );
  }
  let failedAsset = "";
  if (reason === "binary download") {
    failedAsset = "jv-darwin-arm64";
  }
  if (reason === "checksum download") {
    failedAsset = "SHA256SUMS";
  }
  const result = context.run({ FAKE_CURL_FAIL: failedAsset });
  expect(result.code).toBe(1);
  expect(result.stderr).toBe(`jv install: ${message}\n`);
  expect(readFileSync(installed, "utf-8")).toBe("old");
  expect(readdirSync(context.install)).toEqual(["jv"]);
  expect(readdirSync(context.temp)).toEqual([]);
});

test("install pins both downloads to JV_VERSION", () => {
  const result = fixture().run({ JV_VERSION: "v1.2.3" });
  expect(result.code).toBe(0);
  const pinned =
    "https://github.com/joshuaManlunas/jomans-vault/releases/download/v1.2.3";
  expect(result.urls).toEqual([
    `${pinned}/jv-darwin-arm64`,
    `${pinned}/SHA256SUMS`,
  ]);
});

test("install refuses a directory at the jv destination", () => {
  const context = fixture();
  const destination = path.join(context.install, "jv");
  mkdirSync(destination, { recursive: true });
  writeFileSync(path.join(destination, "keep"), "existing");

  const result = context.run();
  expect(result.code).toBe(1);
  expect(result.stderr).toBe(
    `jv install: ${destination} is a directory; remove it or choose another JV_INSTALL_DIR\n`
  );
  expect(result.stdout).toBe("");
  expect(readdirSync(context.install)).toEqual(["jv"]);
  expect(readdirSync(destination)).toEqual(["keep"]);
  expect(readFileSync(path.join(destination, "keep"), "utf-8")).toBe(
    "existing"
  );
  expect(readdirSync(context.temp)).toEqual([]);
});

test.each(["../x", "v", "1.2.3", "v1/other", "v1;exit 0", "v1\nother"])(
  "install refuses invalid JV_VERSION %j before downloading",
  (version) => {
    const context = fixture();
    const result = context.run({ JV_VERSION: version });
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("jv install: invalid JV_VERSION\n");
    expect(result.urls).toEqual([]);
    expect(readdirSync(context.temp)).toEqual([]);
  }
);

test.each([false, true])(
  "install PATH hint when already on PATH: %s",
  (onPath) => {
    const context = fixture();
    const result = context.run({
      PATH: onPath
        ? `${context.env.PATH}:${context.install}`
        : `${context.env.PATH}:${context.install}-other`,
    });
    expect(result.code).toBe(0);
    const hint = `${context.install} is not on your PATH. Add it with: export PATH="${context.install}:$PATH"\n`;
    expect(result.stdout.includes(hint)).toBe(!onPath);
  }
);

test("install defaults to HOME/.local/bin and latest for empty overrides", () => {
  const context = fixture();
  const result = context.run({ JV_INSTALL_DIR: "", JV_VERSION: "" });
  expect(result.code).toBe(0);
  expect(result.stdout).toContain(
    `Installed jv to ${context.env.HOME}/.local/bin/jv\n`
  );
  expect(result.urls).toEqual([
    `${latest}/jv-darwin-arm64`,
    `${latest}/SHA256SUMS`,
  ]);
});
