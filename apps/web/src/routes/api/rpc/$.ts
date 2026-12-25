import { secureVaultRequest } from "@jomans-vault/api/http-security";
import { appRouter } from "@jomans-vault/api/routers/index";
import { RPCHandler } from "@orpc/server/fetch";
import { createFileRoute } from "@tanstack/react-router";

import { createContext } from "../../../context";
import { ENV } from "../../../env.server";

const rpcHandler = new RPCHandler(appRouter);

const handle = ({ request }: { request: Request }) =>
  secureVaultRequest(request, ENV.BETTER_AUTH_URL, async (limited) => {
    const rpcResult = await rpcHandler.handle(limited, {
      prefix: "/api/rpc",
      context: await createContext({ req: limited }),
    });
    return rpcResult.response ?? new Response("Not found", { status: 404 });
  });

export const Route = createFileRoute("/api/rpc/$")({
  server: {
    handlers: {
      HEAD: handle,
      GET: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
    },
  },
});
