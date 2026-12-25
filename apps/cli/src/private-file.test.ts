import { expect, test } from "bun:test";
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { writePrivateJson } from "./private-file";

test.each(["symlink", "hardlink"])(
  "a private write replaces a %s without altering its target",
  async (kind) => {
    const dir = await mkdtemp(pathModule.join(tmpdir(), "jv-private-"));
    try {
      const target = pathModule.join(dir, "unrelated.json");
      const path = pathModule.join(dir, "credentials.json");
      await writeFile(target, "unrelated data", { mode: 0o644 });
      await (kind === "symlink" ? symlink(target, path) : link(target, path));
      await writePrivateJson(path, { key: "dummy-private-key" });
      const targetInfo = await stat(target);
      const privateInfo = await lstat(path);
      expect(await readFile(target, "utf-8")).toBe("unrelated data");
      expect(targetInfo.mode % 0o1000).toBe(0o644);
      expect(privateInfo.isSymbolicLink()).toBe(false);
      expect(privateInfo.mode % 0o1000).toBe(0o600);
      expect(JSON.parse(await readFile(path, "utf-8"))).toEqual({
        key: "dummy-private-key",
      });
      const files = await readdir(dir);
      expect(files.toSorted()).toEqual(["credentials.json", "unrelated.json"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
);

test("serialization failure preserves the previous private file", async () => {
  const dir = await mkdtemp(pathModule.join(tmpdir(), "jv-private-"));
  try {
    const path = pathModule.join(dir, "credentials.json");
    await writePrivateJson(path, { key: "old-dummy-key" });
    await expect(writePrivateJson(path, { invalid: 1n })).rejects.toThrow();
    expect(JSON.parse(await readFile(path, "utf-8"))).toEqual({
      key: "old-dummy-key",
    });
    expect(await readdir(dir)).toEqual(["credentials.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("failed replacement cleans up the temporary private file", async () => {
  const dir = await mkdtemp(pathModule.join(tmpdir(), "jv-private-"));
  try {
    const path = pathModule.join(dir, "credentials.json");
    await mkdir(path);
    await expect(
      writePrivateJson(path, { key: "dummy-key" })
    ).rejects.toThrow();
    expect(await readdir(dir)).toEqual(["credentials.json"]);
    const info = await stat(path);
    expect(info.isDirectory()).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("private files stay owner-readable under a restrictive umask", async () => {
  const dir = await mkdtemp(pathModule.join(tmpdir(), "jv-private-"));
  const previousMask = process.umask(0o777);
  try {
    const path = pathModule.join(dir, "credentials.json");
    await writePrivateJson(path, { key: "dummy-private-key" });
    const info = await stat(path);
    expect(info.mode % 0o1000).toBe(0o600);
  } finally {
    process.umask(previousMask);
    await rm(dir, { recursive: true, force: true });
  }
});
