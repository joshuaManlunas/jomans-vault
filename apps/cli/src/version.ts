// Main publishes stable releases. Only accept canonical numbers before using
// the version in a download URL, tag or workflow output.
const stableVersion =
  /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/u;

export const parseCliManifest = (manifest: unknown) => {
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("version" in manifest) ||
    typeof manifest.version !== "string" ||
    !stableVersion.test(manifest.version)
  ) {
    throw new Error("Invalid jv version. Expected major.minor.patch.");
  }
  return {
    version: manifest.version,
    pullRequest:
      "pullRequest" in manifest && typeof manifest.pullRequest === "number"
        ? manifest.pullRequest
        : undefined,
  };
};
