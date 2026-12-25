import { open, rename, rm } from "node:fs/promises";
import pathModule from "node:path";

export const writePrivateJson = async (path: string, value: unknown) => {
  const contents = `${JSON.stringify(value)}\n`;
  const temporaryPath = pathModule.join(
    pathModule.dirname(path),
    `.jv-${crypto.randomUUID()}.tmp`
  );
  const file = await open(temporaryPath, "wx", 0o600);
  try {
    try {
      await file.chmod(0o600);
      await file.writeFile(contents);
      await file.sync();
    } finally {
      await file.close();
    }
    // Replace the directory entry without following symlinks or modifying
    // other hard links to an old credential file.
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
};
