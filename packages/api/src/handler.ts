import type { Auth } from "@jomans-vault/auth";
import { parseMasterKey } from "@jomans-vault/crypto";
import type { Database } from "@jomans-vault/db";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";

import { createContext } from "./context";
import { secureVaultRequest } from "./http-security";
import { openApiSchemaConverters, openApiSpecOptions } from "./openapi";
import { appRouter } from "./routers/index";

export interface VaultApiHandlerOptions {
  db: Database;
  auth: Auth;
  /** Raw base64 value of VAULT_MASTER_KEY. Validated with parseMasterKey. */
  masterKey: string | undefined;
}

export type VaultApiHandler = (
  request: Request,
  clientAddress?: string
) => Promise<Response>;

export const createVaultApiHandler = ({
  db,
  auth,
  masterKey,
}: VaultApiHandlerOptions): VaultApiHandler => {
  const parsedMasterKey = parseMasterKey(masterKey);
  const trustedUrl = auth.options.baseURL;
  if (typeof trustedUrl !== "string") {
    throw new TypeError("A fixed authentication base URL is required");
  }
  const handler = new OpenAPIHandler(appRouter, {
    plugins: [
      new OpenAPIReferencePlugin({
        schemaConverters: openApiSchemaConverters,
        specGenerateOptions: openApiSpecOptions,
      }),
    ],
  });

  return (request, clientAddress) =>
    secureVaultRequest(request, trustedUrl, async (limited) => {
      const { response } = await handler.handle(limited, {
        prefix: "/api/v1",
        context: await createContext({
          db,
          auth,
          headers: limited.headers,
          masterKey: parsedMasterKey,
          clientAddress,
        }),
      });
      return response ?? new Response("Not found", { status: 404 });
    });
};
