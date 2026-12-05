import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { findLink, resolveVaultUrl } from "./config";
import { UsageError } from "./errors";

const expectUsageError = async (
  action: () => Promise<unknown>
): Promise<UsageError> => {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(UsageError);
  return caught as UsageError;
};

test("resolveVaultUrl allows https and loopback http, and rejects non-loopback http (table driven)", async () => {
  const accepted: { input: string; expected: string }[] = [
    {
      input: "https://vault.example.com",
      expected: "https://vault.example.com",
    },
    {
      input: "https://vault.example.com/subpath/",
      expected: "https://vault.example.com/subpath",
    },
    { input: "https://192.168.1.5:8443", expected: "https://192.168.1.5:8443" },
    { input: "http://localhost:3001", expected: "http://localhost:3001" },
    { input: "http://LOCALHOST:3001/", expected: "http://localhost:3001" },
    { input: "http://localhost.", expected: "http://localhost." },
    {
      input: "http://app.localhost:3001",
      expected: "http://app.localhost:3001",
    },
    {
      input: "http://a.b.localhost:8080",
      expected: "http://a.b.localhost:8080",
    },
    { input: "http://127.0.0.1:3001", expected: "http://127.0.0.1:3001" },
    { input: "http://127.0.1.1", expected: "http://127.0.1.1" },
    { input: "http://127.255.255.254", expected: "http://127.255.255.254" },
    { input: "http://[::1]:3001", expected: "http://[::1]:3001" },
    { input: "http://[0:0:0:0:0:0:0:1]", expected: "http://[::1]" },
  ];

  await Promise.all(
    accepted.map(async ({ input, expected }) => {
      expect(await resolveVaultUrl({ flag: input, env: {} })).toBe(expected);
    })
  );

  const rejectedRemoteHttp = [
    "http://vault.example.com",
    "http://vault.example.com:3001",
    "http://192.168.1.5",
    "http://192.168.1.5:3001",
    "http://0.0.0.0:3001",
    "http://[::]:3001",
    "http://[2001:db8::1]",
    "http://localhost.example.com",
    "http://notlocalhost",
    "http://127.0.0.1.example.com",
    "http://.localhost",
  ];

  await Promise.all(
    rejectedRemoteHttp.map(async (input) => {
      const error = await expectUsageError(() =>
        resolveVaultUrl({ flag: input, env: {} })
      );
      expect(error.message).toContain("https://");
    })
  );

  const invalidSchemes = ["ftp://vault.example.com", "not a url", ""];
  await Promise.all(
    invalidSchemes.map(async (input) => {
      const error = await expectUsageError(() =>
        resolveVaultUrl({ flag: input, env: {} })
      );
      expect(error.message).toBe(
        `Invalid vault URL "${input}": use an http:// or https:// URL.`
      );
    })
  );
});

test("resolveVaultUrl and findLink reject remote http URLs from every config source", async () => {
  const dir = await mkdtemp(pathModule.join(tmpdir(), "jv-config-test-"));
  try {
    const remote = "http://vault.example.com";
    const xdg = pathModule.join(dir, "xdg");
    await mkdir(pathModule.join(xdg, "jv"), { recursive: true });
    await writeFile(
      pathModule.join(xdg, "jv", "config.json"),
      JSON.stringify({ url: remote })
    );
    await writeFile(
      pathModule.join(dir, "jv.json"),
      JSON.stringify({ project: "my-app", env: "development", url: remote })
    );

    const sources: (() => Promise<unknown>)[] = [
      () => resolveVaultUrl({ flag: remote, env: {} }),
      () => resolveVaultUrl({ env: { JV_URL: remote } }),
      () => resolveVaultUrl({ env: {}, linked: remote }),
      () => resolveVaultUrl({ env: { XDG_CONFIG_HOME: xdg } }),
      () => findLink(dir),
    ];

    await Promise.all(
      sources.map(async (load) => {
        const error = await expectUsageError(load);
        expect(error.message).toContain("https://");
      })
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
