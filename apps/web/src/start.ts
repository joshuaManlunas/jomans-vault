import { secureVaultResponse } from "@jomans-vault/api/http-security";
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";

const securityHeaders = createMiddleware().server(
  async ({ next: handleRequest }) => {
    const result = await handleRequest();
    return { ...result, response: secureVaultResponse(result.response) };
  }
);

const serverFunctionCsrf = createCsrfMiddleware({
  filter: (context) => context.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, serverFunctionCsrf],
}));
