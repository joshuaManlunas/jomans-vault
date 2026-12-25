export const VAULT_MAX_BODY_BYTES = 1_048_576;

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

const httpError = (status: number, message: string): Response =>
  Response.json({ message }, { status });

const cancelBody = async (reader: { cancel: () => Promise<void> }) => {
  try {
    await reader.cancel();
  } catch {
    // Cancellation can race with a disconnected client's stream error.
  }
};

const trustedSource = (request: Request, trustedOrigin: string): boolean => {
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== trustedOrigin) {
    return false;
  }
  const site = request.headers.get("Sec-Fetch-Site");
  if (site !== null && site !== "same-origin" && site !== "none") {
    return false;
  }
  if (safeMethods.has(request.method) || !request.headers.get("Cookie")) {
    return true;
  }
  if (origin === trustedOrigin || site === "same-origin") {
    return true;
  }
  // Older browsers may supply Referer instead of Origin. The target origin
  // comes from server configuration, never Host or forwarding headers.
  try {
    return (
      new URL(request.headers.get("Referer") ?? "").origin === trustedOrigin
    );
  } catch {
    return false;
  }
};

const limitBody = async (request: Request): Promise<Request | Response> => {
  if (Number(request.headers.get("Content-Length")) > VAULT_MAX_BODY_BYTES) {
    return httpError(413, "Request body too large");
  }
  if (!request.body) {
    return request;
  }
  const reader = request.body.getReader();
  const buffer = new Uint8Array(VAULT_MAX_BODY_BYTES);
  let size = 0;
  try {
    while (true) {
      // oxlint-disable-next-line no-await-in-loop -- Count each chunk before reading any more bytes.
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (size + value.byteLength > VAULT_MAX_BODY_BYTES) {
        // Do not wait for an untrusted stream's cancellation to complete.
        void cancelBody(reader);
        return httpError(413, "Request body too large");
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } catch {
    return httpError(400, "Invalid request body");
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

export const secureVaultResponse = (response: Response): Response => {
  // Copy headers so immutable responses (for example redirects) work too.
  const secured = new Response(response.body, response);
  secured.headers.set("Cache-Control", "private, no-store");
  secured.headers.set("X-Content-Type-Options", "nosniff");
  secured.headers.set("X-Frame-Options", "DENY");
  secured.headers.set("Referrer-Policy", "no-referrer");
  secured.headers.append(
    "Content-Security-Policy",
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  );
  return secured;
};

/** Apply before authentication or parsing to both REST and browser RPC. */
export const secureVaultRequest = async (
  request: Request,
  trustedUrl: string,
  handle: (request: Request) => Promise<Response> | Response
): Promise<Response> => {
  const trustedOrigin = new URL(trustedUrl).origin;
  let response: Response;
  if (trustedSource(request, trustedOrigin)) {
    const limited = await limitBody(request);
    response = limited instanceof Response ? limited : await handle(limited);
  } else {
    response = httpError(403, "Forbidden");
  }
  return secureVaultResponse(response);
};
