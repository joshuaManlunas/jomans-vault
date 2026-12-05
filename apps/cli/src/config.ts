import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import pathModule from "node:path";

import * as z from "zod";

import { UsageError } from "./errors";

export const configDir = (env: NodeJS.ProcessEnv): string =>
  pathModule.join(
    env.XDG_CONFIG_HOME && pathModule.isAbsolute(env.XDG_CONFIG_HOME)
      ? env.XDG_CONFIG_HOME
      : pathModule.join(env.HOME || homedir(), ".config"),
    "jv"
  );

export const readJson = async (path: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(path, "utf-8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
};

export const writePrivateJson = async (path: string, value: unknown) => {
  const file = await open(path, "w", 0o600);
  try {
    await file.chmod(0o600);
    await file.writeFile(`${JSON.stringify(value)}\n`);
  } finally {
    await file.close();
  }
};

export const readRememberedUrl = async (
  env: NodeJS.ProcessEnv
): Promise<string | null> => {
  const value = await readJson(pathModule.join(configDir(env), "config.json"));
  return value === null ? null : z.object({ url: z.string() }).parse(value).url;
};

export const writeRememberedUrl = async (
  env: NodeJS.ProcessEnv,
  url: string
) => {
  const dir = configDir(env);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writePrivateJson(pathModule.join(dir, "config.json"), { url });
};

const ipv4LoopbackPattern =
  /^127(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/u;

const isLoopbackHost = (hostname: string): boolean => {
  const lower = hostname.toLowerCase();
  if (lower === "[::1]" || ipv4LoopbackPattern.test(lower)) {
    return true;
  }
  const bare = lower.endsWith(".") ? lower.slice(0, -1) : lower;
  return (
    bare === "localhost" ||
    (bare.endsWith(".localhost") &&
      !bare.startsWith(".") &&
      !bare.includes(".."))
  );
};

export const resolveVaultUrl = async ({
  flag,
  env,
  linked,
}: {
  flag?: string;
  linked?: string;
  env: NodeJS.ProcessEnv;
}): Promise<string> => {
  const value =
    flag ?? (env.JV_URL || linked || (await readRememberedUrl(env)));
  if (value === null || value === undefined) {
    throw new UsageError(
      "No vault URL. Pass --url <url>, set JV_URL, or log in once with --url."
    );
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new UsageError(
      `Invalid vault URL "${value}": use an http:// or https:// URL.`
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UsageError(
      `Invalid vault URL "${value}": use an http:// or https:// URL.`
    );
  }
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    throw new UsageError(
      `Invalid vault URL "${value}": use https:// for non-loopback hosts (http:// is only allowed for localhost, 127.0.0.0/8, and [::1]).`
    );
  }
  return url.origin + url.pathname.replace(/\/+$/u, "");
};

const slugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9-]+$/u);
const linkSchema = z.object({
  project: slugSchema,
  env: slugSchema,
  url: z.string().optional(),
});
type Link = z.infer<typeof linkSchema>;

export const validateSlug = (value: string): void => {
  if (!slugSchema.safeParse(value).success) {
    throw new UsageError(
      "Invalid project or environment: use 1 to 64 lowercase letters, numbers or hyphens."
    );
  }
};

export const findLink = async (
  cwd: string
): Promise<(Link & { path: string }) | null> => {
  let dir = pathModule.resolve(cwd);
  while (true) {
    const path = pathModule.join(dir, "jv.json");
    let contents: string | undefined;
    try {
      // oxlint-disable-next-line no-await-in-loop -- Search each ancestor only after the nearer file is absent.
      contents = await readFile(path, "utf-8");
    } catch (error) {
      if (
        !(error instanceof Error && "code" in error && error.code === "ENOENT")
      ) {
        throw new UsageError(`Could not read jv.json at ${path}.`);
      }
    }
    if (contents !== undefined) {
      let value: Link;
      try {
        value = linkSchema.parse(JSON.parse(contents));
      } catch {
        throw new UsageError(
          `Invalid jv.json at ${path}: expected {"project": "<slug>", "env": "<slug>"} with an optional "url".`
        );
      }
      if (value.url !== undefined) {
        // oxlint-disable-next-line no-await-in-loop -- Validate the nearest link before returning it.
        value.url = await resolveVaultUrl({ flag: value.url, env: {} });
      }
      return { path, ...value };
    }
    const parent = pathModule.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
};

export const writeLink = async (dir: string, link: Link): Promise<void> => {
  const temporaryPath = pathModule.join(dir, `.jv-${crypto.randomUUID()}.tmp`);
  const file = await open(temporaryPath, "wx");
  try {
    try {
      await file.writeFile(
        `${JSON.stringify({ project: link.project, env: link.env, url: link.url }, null, 2)}\n`
      );
    } finally {
      await file.close();
    }
    // Replace the directory entry without following an existing link.
    await rename(temporaryPath, pathModule.join(dir, "jv.json"));
  } finally {
    await rm(temporaryPath, { force: true });
  }
};
