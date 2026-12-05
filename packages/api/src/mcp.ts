import { parseMasterKey } from "@jomans-vault/crypto";
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isLegacyRequest,
} from "@modelcontextprotocol/server";
import type {
  CallToolResult,
  McpHttpHandler,
  McpServerFactory,
} from "@modelcontextprotocol/server";
import { ORPCError, call } from "@orpc/server";
import * as z from "zod";

import { createContext } from "./context";
import type { Context } from "./context";
import type { VaultApiHandler, VaultApiHandlerOptions } from "./handler";
import { createRateLimiter } from "./rate-limit";
import { isReservedEnvName, reservedEnvNameMessage } from "./reserved-env";
import { secretsRouter } from "./routers/secrets";
import { secretKey, slug } from "./routers/validation";

export const MCP_MAX_BODY_BYTES = 131_072;
export const MCP_RATE_WINDOW_MS = 60_000;
export const MCP_KEY_RATE_LIMIT = 120;
export const MCP_IP_RATE_LIMIT = 30;
export const MCP_MAX_RATE_BUCKETS = 10_000;

export interface VaultMcpHandlerOptions extends VaultApiHandlerOptions {
  /** Test hook: clock for the rate limiter. Defaults to Date.now. */
  now?: () => number;
}

const toolError = (error: unknown): CallToolResult => {
  let text = "Internal error";
  if (error instanceof ORPCError) {
    switch (error.code) {
      case "NOT_FOUND": {
        text = "Not found";
        break;
      }
      case "FORBIDDEN": {
        text = "Forbidden";
        break;
      }
      case "BAD_REQUEST": {
        text = "Invalid input";
        break;
      }
      case "TOO_MANY_REQUESTS": {
        text = "Too many requests";
        break;
      }
      default: {
        break;
      }
    }
  }
  return { isError: true, content: [{ type: "text", text }] };
};

const toolResult = (data: Record<string, unknown>): CallToolResult => ({
  structuredContent: data,
  content: [{ type: "text", text: JSON.stringify(data) }],
});

const createServer = (context: Context): McpServer => {
  const server = new McpServer(
    { name: "jomans-vault", version: "1.0.0" },
    { capabilities: { tools: { listChanged: false } } }
  );
  server.registerTool(
    "list_keys",
    {
      description:
        "List the key names in a project environment. Never returns values. Needs the read permission.",
      inputSchema: z.object({ project: slug, environment: slug }),
      outputSchema: z.object({
        keys: z.array(
          z.object({
            key: z.string(),
            kind: z.enum(["secret", "env", "token"]),
            version: z.number(),
            updatedAt: z.string(),
          })
        ),
      }),
    },
    async ({ project, environment }) => {
      try {
        const keys = await call(
          secretsRouter.list,
          { project, env: environment },
          { context }
        );
        return toolResult({ keys });
      } catch (error) {
        return toolError(error);
      }
    }
  );
  server.registerTool(
    "set_secret",
    {
      description:
        "Store a secret value in a project environment, creating the key or adding a new version. Never returns the value. Needs the write permission.",
      inputSchema: z.object({
        project: slug,
        environment: slug,
        key: secretKey,
        value: z.string(),
      }),
      outputSchema: z.object({ key: z.string(), version: z.number() }),
    },
    async ({ project, environment, key, value }) => {
      try {
        const result = await call(
          secretsRouter.set,
          { project, env: environment, key, value },
          { context }
        );
        return toolResult({ key: result.key, version: result.version });
      } catch (error) {
        if (
          error instanceof ORPCError &&
          error.code === "BAD_REQUEST" &&
          isReservedEnvName(key) &&
          error.message === reservedEnvNameMessage(key)
        ) {
          return {
            isError: true,
            content: [{ type: "text", text: error.message }],
          };
        }
        return toolError(error);
      }
    }
  );
  return server;
};

const httpError = (status: number, code: number, message: string): Response =>
  Response.json(
    { jsonrpc: "2.0", error: { code, message }, id: null },
    { status }
  );

const limitBody = async (request: Request): Promise<Request | Response> => {
  if (!request.body) {
    return request;
  }
  if (Number(request.headers.get("Content-Length")) > MCP_MAX_BODY_BYTES) {
    return httpError(413, -32_600, "Request body too large");
  }
  const reader = request.body.getReader();
  const buffer = new Uint8Array(MCP_MAX_BODY_BYTES);
  let size = 0;
  try {
    while (true) {
      // oxlint-disable-next-line no-await-in-loop -- Read one chunk at a time to enforce the byte ceiling.
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (size + value.byteLength > MCP_MAX_BODY_BYTES) {
        // oxlint-disable-next-line no-await-in-loop -- Stop the stream immediately when it exceeds the ceiling.
        await reader.cancel();
        return httpError(413, -32_600, "Request body too large");
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const headers = new Headers(request.headers);
  headers.set("Content-Length", String(size));
  return new Request(request.url, {
    method: request.method,
    headers,
    body: buffer.subarray(0, size),
    signal: request.signal,
  });
};

const serveMcp = async (
  request: Request,
  factory: McpServerFactory,
  modern: McpHttpHandler
): Promise<Response> => {
  if (await isLegacyRequest(request)) {
    if (request.method !== "POST") {
      const response = httpError(405, -32_000, "Method not allowed.");
      response.headers.set("Allow", "POST");
      return response;
    }
    const server = await factory({ era: "legacy", requestInfo: request });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } finally {
      await server.close();
    }
  }
  return await modern.fetch(request);
};

export const createVaultMcpHandler = ({
  db,
  auth,
  masterKey,
  now = Date.now,
}: VaultMcpHandlerOptions): VaultApiHandler => {
  const parsedMasterKey = parseMasterKey(masterKey);
  const limiterOptions = {
    windowMs: MCP_RATE_WINDOW_MS,
    maxBuckets: MCP_MAX_RATE_BUCKETS,
    now,
  };
  const keyLimiter = createRateLimiter({
    ...limiterOptions,
    limit: MCP_KEY_RATE_LIMIT,
  });
  const ipLimiter = createRateLimiter({
    ...limiterOptions,
    limit: MCP_IP_RATE_LIMIT,
  });
  const contexts = new WeakMap<Request, Context>();
  const factory: McpServerFactory = ({ requestInfo }) => {
    const context = requestInfo && contexts.get(requestInfo);
    if (!context) {
      throw new Error("Missing MCP request context");
    }
    return createServer(context);
  };
  const modern = createMcpHandler(factory, {
    responseMode: "json",
    legacy: "reject",
    // Listen streams ignore responseMode; refuse them before the SSE ack.
    maxSubscriptions: 0,
  });
  return async (request, clientAddress) => {
    let response: Response;
    if (request.headers.has("Origin")) {
      response = httpError(403, -32_600, "Forbidden");
    } else {
      const context = await createContext({
        db,
        auth,
        headers: request.headers,
        masterKey: parsedMasterKey,
        clientAddress,
      });
      const rate =
        context.principal?.type === "apiKey"
          ? keyLimiter.take(context.principal.keyId)
          : ipLimiter.take(context.ip);
      if (!rate.allowed) {
        response = httpError(429, -32_000, "Too many requests");
        response.headers.set("Retry-After", String(rate.retryAfterSeconds));
      } else if (context.principal?.type === "apiKey") {
        const limited = await limitBody(request);
        if (limited instanceof Response) {
          response = limited;
        } else {
          contexts.set(limited, context);
          try {
            response = await serveMcp(limited, factory, modern);
          } finally {
            contexts.delete(limited);
          }
        }
      } else {
        response = httpError(401, -32_001, "Unauthorized");
        response.headers.set("WWW-Authenticate", "Bearer");
      }
    }
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
};
