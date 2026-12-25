import { afterAll, beforeAll, expect, test } from "bun:test";

const serverEntry = new URL(
  "../apps/web/.output/server/index.mjs",
  import.meta.url
);
let server: ReturnType<typeof Bun.spawn> | undefined;
let output: Promise<void>[] = [];
let baseURL: string;

beforeAll(async () => {
  if (!(await Bun.file(serverEntry).exists())) {
    throw new Error("Build the web application before running its HTTP tests.");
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
  const child = Bun.spawn(["node", serverEntry.pathname], {
    cwd: new URL("../apps/web", import.meta.url).pathname,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: "0",
      NO_COLOR: "1",
      BETTER_AUTH_SECRET: "http-test-placeholder-secret-0000000000",
      BETTER_AUTH_URL: "https://vault.example.test",
      DATABASE_URL: "postgresql://unused@127.0.0.1:1/unused",
      VAULT_MASTER_KEY: Buffer.alloc(32).toString("base64"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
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
}, 20_000);

afterAll(async () => {
  server?.kill();
  await server?.exited;
  await Promise.all(output);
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
