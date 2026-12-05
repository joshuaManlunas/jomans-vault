import { createContext as createApiContext } from "@jomans-vault/api/context";
import { parseMasterKey } from "@jomans-vault/crypto";
import { getRequestIP } from "@tanstack/react-start/server";

import { ENV } from "./env.server";
import { db, auth } from "./services";

let masterKey: Uint8Array | undefined;

export const createContext = async ({ req }: { req: Request }) => {
  masterKey ??= parseMasterKey(ENV.VAULT_MASTER_KEY);
  return await createApiContext({
    db,
    auth,
    headers: req.headers,
    masterKey,
    clientAddress: getRequestIP(),
  });
};

export type Context = Awaited<ReturnType<typeof createContext>>;
