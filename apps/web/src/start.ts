import { secureVaultResponse } from "@jomans-vault/api/http-security";
import { createMiddleware, createStart } from "@tanstack/react-start";

const securityHeaders = createMiddleware().server(
  async ({ next: handleRequest }) => {
    const result = await handleRequest();
    return { ...result, response: secureVaultResponse(result.response) };
  }
);

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders],
}));
