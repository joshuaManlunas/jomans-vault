import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import pathModule from "node:path";
import { fileURLToPath } from "node:url";

const webDirectory = new URL("../apps/web/", import.meta.url);
const productionOutput = fileURLToPath(new URL(".output", webDirectory));
const previewManifest = new URL(
  "node_modules/.nitro/last-build.json",
  webDirectory
);
const environment = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  BUN_RUNTIME_TRANSPILER_CACHE_PATH:
    process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH,
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  PORT: "0",
  NO_COLOR: "1",
  BETTER_AUTH_SECRET: "http-test-placeholder-secret-0000000000",
  BETTER_AUTH_URL: "https://vault.example.test",
  DATABASE_URL: "postgresql://unused@127.0.0.1:1/unused",
  VAULT_MASTER_KEY: Buffer.alloc(32).toString("base64"),
};
let server: ReturnType<typeof Bun.spawn> | undefined;
let output: Promise<void>[] = [];
let baseURL: string;
let fixture: string | undefined;
let outputBefore: string | null;
let previewBefore: Buffer | null;

const readPreviewManifest = async (): Promise<Buffer | null> => {
  try {
    return await readFile(previewManifest);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
};

const snapshot = async (directory: string): Promise<string | null> => {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
  const files = await Promise.all(
    entries
      .toSorted((left, right) => left.name.localeCompare(right.name))
      .map(async (entry) => {
        const path = pathModule.join(directory, entry.name);
        let fingerprint;
        if (entry.isDirectory()) {
          fingerprint = await snapshot(path);
        } else if (entry.isSymbolicLink()) {
          fingerprint = `symlink:${await readlink(path)}`;
        } else {
          fingerprint = createHash("sha256")
            .update(await readFile(path))
            .digest("hex");
        }
        return [entry.name, fingerprint];
      })
  );
  return JSON.stringify(files);
};

beforeAll(async () => {
  outputBefore = await snapshot(productionOutput);
  previewBefore = await readPreviewManifest();
  fixture = await mkdtemp(pathModule.join(tmpdir(), "jv-http-security-"));
  await symlink(
    fileURLToPath(new URL("node_modules", webDirectory)),
    pathModule.join(fixture, "node_modules"),
    "dir"
  );
  const fixtureOutput = pathModule.join(fixture, "output");
  const configPath = pathModule.join(fixture, "vite.config.mjs");
  await writeFile(
    configPath,
    `import config from ${JSON.stringify(fileURLToPath(new URL("vite.config.ts", webDirectory)))};
export default {
  ...config,
  cacheDir: ${JSON.stringify(pathModule.join(fixture, "cache"))},
  build: { ...config.build, outDir: ${JSON.stringify(pathModule.join(fixture, "client"))} },
  nitro: {
    ...config.nitro,
    buildDir: ${JSON.stringify(pathModule.join(fixture, "build"))},
    output: {
      dir: ${JSON.stringify(fixtureOutput)},
      serverDir: ${JSON.stringify(pathModule.join(fixtureOutput, "server"))},
      publicDir: ${JSON.stringify(pathModule.join(fixtureOutput, "public"))},
    },
  },
};
`
  );
  // Build current source into disposable output, independent of Turbo's cache
  // and of any existing production bundle in the checkout.
  const build = Bun.spawn(
    [process.execPath, "run", "build", "--config", configPath],
    {
      cwd: fileURLToPath(webDirectory),
      env: environment,
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  const buildTimer = setTimeout(() => build.kill(), 90_000);
  try {
    const [code, stdout, stderr] = await Promise.all([
      build.exited,
      new Response(build.stdout).text(),
      new Response(build.stderr).text(),
    ]);
    if (code !== 0) {
      throw new Error(`Web test build failed (${code}): ${stderr || stdout}`);
    }
  } finally {
    clearTimeout(buildTimer);
    // Nitro records preview metadata outside its configured build directory.
    await (previewBefore === null
      ? rm(previewManifest, { force: true })
      : writeFile(previewManifest, previewBefore));
  }
  const ready = Promise.withResolvers<string>();
  let logs = "";
  const consume = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      logs = (logs + decoder.decode(chunk, { stream: true })).slice(-8192);
      const match = logs.match(/Listening on: (?<url>http:\/\/\S+)/u);
      if (match?.groups?.url) {
        ready.resolve(new URL(match.groups.url).origin);
      }
    }
  };
  const child = Bun.spawn(
    ["node", pathModule.join(fixtureOutput, "server/index.mjs")],
    {
      cwd: fileURLToPath(webDirectory),
      env: environment,
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  server = child;
  output = [consume(child.stdout), consume(child.stderr)];
  const exited = async () => {
    const code = await child.exited;
    ready.reject(new Error(`Web test server exited (${code}): ${logs}`));
  };
  void exited();
  const timer = setTimeout(() => {
    ready.reject(new Error(`Web test server did not start: ${logs}`));
  }, 15_000);
  try {
    baseURL = await ready.promise;
  } finally {
    clearTimeout(timer);
  }
}, 120_000);

afterAll(async () => {
  try {
    server?.kill();
    await server?.exited;
    await Promise.all(output);
  } finally {
    if (fixture) {
      await rm(fixture, { recursive: true, force: true });
    }
  }
});

test("HTTP fixtures preserve the configured production build", async () => {
  expect(await snapshot(productionOutput)).toBe(outputBefore);
});

test("HTTP fixtures preserve Nitro preview metadata", async () => {
  expect(await readPreviewManifest()).toEqual(previewBefore);
});

const untrustedSources: {
  name: string;
  headers: Record<string, string>;
}[] = [
  { name: "foreign origin", headers: { Origin: "https://attacker.example" } },
  { name: "opaque origin", headers: { Origin: "null" } },
  { name: "cross-site fetch", headers: { "Sec-Fetch-Site": "cross-site" } },
  { name: "sibling-site fetch", headers: { "Sec-Fetch-Site": "same-site" } },
  { name: "missing source", headers: {} },
  {
    name: "foreign referer",
    headers: { Referer: "https://attacker.example/page" },
  },
];

test.each(
  ["GET", "POST"].flatMap((method) =>
    untrustedSources.map((source) => ({ method, ...source }))
  )
)(
  "server functions reject $method with $name before dispatch",
  async ({ method, headers }) => {
    // No function needs to exist: source validation must precede dispatch.
    const response = await fetch(`${baseURL}/_serverFn/csrf-regression-probe`, {
      method,
      headers: {
        Cookie: "better-auth.session_token=dummy-session",
        ...headers,
      },
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  }
);

test("same-origin server-function traffic reaches dispatch", async () => {
  const response = await fetch(`${baseURL}/_serverFn/csrf-regression-probe`, {
    headers: { Origin: baseURL, "Sec-Fetch-Site": "same-origin" },
  });
  expect(response.status).not.toBe(403);
});

test("headerless CLI requests to the REST API remain allowed", async () => {
  const response = await fetch(`${baseURL}/api/v1/spec.json`);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
});

test.each([
  { path: "/api/v1/login-requests", body: {}, status: 400 },
  { path: "/api/rpc/healthCheck", body: { json: null }, status: 200 },
])(
  "production Node handles a buffered body at $path",
  async ({ path, body, status }) => {
    const response = await fetch(`${baseURL}${path}`, {
      method: "POST",
      headers: {
        Origin: "https://vault.example.test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(status);
  }
);
