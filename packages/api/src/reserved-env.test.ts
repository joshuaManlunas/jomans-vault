import { expect, test } from "bun:test";

import {
  isReservedEnvName,
  RESERVED_ENV_NAMES,
  reservedEnvNameMessage,
} from "./reserved-env";

test.each([...RESERVED_ENV_NAMES, "DYLD_INSERT_LIBRARIES"])(
  "%s is reserved",
  (name) => {
    expect(isReservedEnvName(name)).toBe(true);
    expect(reservedEnvNameMessage(name)).toBe(
      `${name} is reserved because it controls how programs start. Use a different name.`
    );
  }
);

test.each([
  "GIT_SSH_COMMAND",
  "GIT_CONFIG_KEY_0",
  "GIT_CONFIG_VALUE_12",
  "BASH_FUNC_ls%%",
  "EDITOR",
  "PROMPT_COMMAND",
  "RUSTC_WRAPPER",
])("%s is reserved for program control", (name) => {
  expect(isReservedEnvName(name)).toBe(true);
});

test.each([
  "DYLD",
  "GIT_CONFIG_KEY",
  "GIT_CONFIG_VALUE",
  "MY_GIT_SSH_COMMAND",
  "MY_PATH",
  "PATH_PREFIX",
  "NODE_ENV",
  "NODE_EXTRA_CA_CERTS",
  "path",
])("%s is ordinary", (name) => {
  expect(isReservedEnvName(name)).toBe(false);
});
