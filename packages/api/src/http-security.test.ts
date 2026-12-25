import { expect, test } from "bun:test";

import {
  secureVaultRequest,
  secureVaultResponse,
  VAULT_MAX_BODY_BYTES,
} from "./http-security";

const origin = "https://vault.example.com";
const cookie = "better-auth.session_token=dummy-session";

interface RequestCase {
  name: string;
  headers: Record<string, string>;
}

const rejectedSources: RequestCase[] = [
  { name: "foreign origin", headers: { Origin: "https://attacker.example" } },
  { name: "opaque origin", headers: { Origin: "null" } },
  { name: "origin prefix", headers: { Origin: `${origin}.attacker.example` } },
  { name: "different port", headers: { Origin: `${origin}:444` } },
  { name: "different scheme", headers: { Origin: "http://vault.example.com" } },
  { name: "cross-site metadata", headers: { "Sec-Fetch-Site": "cross-site" } },
  { name: "sibling site metadata", headers: { "Sec-Fetch-Site": "same-site" } },
  { name: "cookie without source", headers: { Cookie: cookie } },
  {
    name: "cookie with foreign referer",
    headers: { Cookie: cookie, Referer: "https://attacker.example/page" },
  },
  {
    name: "spoofed forwarding host",
    headers: {
      Origin: "https://attacker.example",
      "X-Forwarded-Host": "attacker.example",
      "X-Forwarded-Proto": "https",
    },
  },
  {
    name: "bad origin despite trusted referer and metadata",
    headers: {
      Origin: "null",
      Referer: `${origin}/page`,
      "Sec-Fetch-Site": "same-origin",
    },
  },
];

test.each(rejectedSources)(
  "rejects $name before the handler reads or authenticates",
  async ({ headers }) => {
    let called = false;
    const request = new Request("http://internal:3001/api/v1/projects", {
      method: "POST",
      headers,
      body: "PRIVATE_BODY_MARKER",
    });
    const response = await secureVaultRequest(request, origin, () => {
      called = true;
      return new Response("unexpected");
    });
    expect(response.status).toBe(403);
    expect(called).toBe(false);
    expect(request.bodyUsed).toBe(false);
    expect(await response.text()).not.toContain("PRIVATE_BODY_MARKER");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  }
);

const acceptedSources: RequestCase[] = [
  { name: "browser origin", headers: { Cookie: cookie, Origin: origin } },
  {
    name: "same-origin metadata",
    headers: { Cookie: cookie, "Sec-Fetch-Site": "same-origin" },
  },
  {
    name: "older browser referer",
    headers: { Cookie: cookie, Referer: `${origin}/projects/app` },
  },
  { name: "CLI API key", headers: { "x-api-key": "jv_dummy-key" } },
  { name: "CLI bearer key", headers: { Authorization: "Bearer jv_dummy-key" } },
  { name: "anonymous CLI login", headers: {} },
];

test.each(acceptedSources)(
  "preserves $name request data behind a reverse proxy",
  async ({ headers }) => {
    const body = JSON.stringify({ value: "秘密\u0000\n🔐" });
    const response = await secureVaultRequest(
      new Request("http://internal:3001/api/v1/projects", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body,
      }),
      `${origin}/subpath`,
      async (request) => {
        expect(request.url).toBe("http://internal:3001/api/v1/projects");
        expect(request.headers.get("Content-Type")).toBe("application/json");
        expect(request.headers.get("Content-Length")).toBe(
          String(new TextEncoder().encode(body).byteLength)
        );
        expect(await request.text()).toBe(body);
        return new Response("accepted", { status: 201 });
      }
    );
    expect(response.status).toBe(201);
    expect(await response.text()).toBe("accepted");
  }
);

test.each(["GET", "HEAD"])(
  "allows %s navigation without origin headers",
  async (method) => {
    const response = await secureVaultRequest(
      new Request(`${origin}/api/v1/projects`, {
        method,
        headers: { Cookie: cookie },
      }),
      origin,
      () => new Response(null, { status: 204 })
    );
    expect(response.status).toBe(204);
  }
);

test.each(["POST", "PUT", "PATCH", "DELETE"])(
  "checks the origin for %s",
  async (method) => {
    const response = await secureVaultRequest(
      new Request(`${origin}/api/v1/projects`, {
        method,
        headers: { Cookie: cookie, Origin: "https://attacker.example" },
      }),
      origin,
      () => new Response(null, { status: 204 })
    );
    expect(response.status).toBe(403);
  }
);

test.each([undefined, "1", String(VAULT_MAX_BODY_BYTES + 1)])(
  "rejects an oversized stream with Content-Length %s before parsing",
  async (length) => {
    let called = false;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(VAULT_MAX_BODY_BYTES));
        controller.enqueue(new Uint8Array(1));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = await secureVaultRequest(
      new Request(`${origin}/api/v1/projects`, {
        method: "POST",
        headers: length ? { "Content-Length": length } : {},
        body,
      }),
      origin,
      () => {
        called = true;
        return new Response("unexpected");
      }
    );
    expect(response.status).toBe(413);
    expect(called).toBe(false);
    if (length !== String(VAULT_MAX_BODY_BYTES + 1)) {
      expect(cancelled).toBe(true);
    }
  }
);

test("accepts the byte ceiling, including a maximally escaped allowed secret", async () => {
  const escapedValue = `{"value":"${"\\u0000".repeat(65_536)}"}`;
  const body = escapedValue.padEnd(VAULT_MAX_BODY_BYTES, " ");
  const response = await secureVaultRequest(
    new Request(`${origin}/api/v1/projects`, { method: "POST", body }),
    origin,
    async (request) => {
      expect(await request.json()).toEqual({ value: "\u0000".repeat(65_536) });
      return new Response("accepted");
    }
  );
  expect(response.status).toBe(200);
});

test("a broken body stream returns a generic error without calling the handler", async () => {
  const response = await secureVaultRequest(
    new Request(`${origin}/api/v1/projects`, {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          controller.error(new Error("PRIVATE_STREAM_ERROR"));
        },
      }),
    }),
    origin,
    () => new Response("unexpected")
  );
  expect(response.status).toBe(400);
  expect(await response.text()).not.toContain("PRIVATE_STREAM_ERROR");
});

test("buffered requests retain the caller's cancellation signal", async () => {
  const controller = new AbortController();
  const response = await secureVaultRequest(
    new Request(`${origin}/api/v1/projects`, {
      method: "POST",
      body: "{}",
      signal: controller.signal,
    }),
    origin,
    (request) => {
      controller.abort();
      expect(request.signal.aborted).toBe(true);
      return new Response("accepted");
    }
  );
  expect(response.status).toBe(200);
});

test("security headers preserve cookies, response data and status", async () => {
  const response = secureVaultResponse(
    new Response("private page", {
      status: 201,
      headers: [
        ["Cache-Control", "public, max-age=86400"],
        ["Set-Cookie", "session=dummy; HttpOnly"],
        ["Set-Cookie", "other=dummy; Secure"],
      ],
    })
  );
  expect(response.status).toBe(201);
  expect(await response.text()).toBe("private page");
  expect(response.headers.getSetCookie()).toHaveLength(2);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(response.headers.get("Content-Security-Policy")).toBe(
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  );
});

test("security headers support immutable redirects", () => {
  const response = secureVaultResponse(
    Response.redirect(`${origin}/login`, 302)
  );
  expect(response.status).toBe(302);
  expect(response.headers.get("Location")).toBe(`${origin}/login`);
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
});

test("security headers retain a stricter existing content security policy", () => {
  const response = secureVaultResponse(
    new Response(null, {
      headers: { "Content-Security-Policy": "default-src 'none'" },
    })
  );
  expect(response.headers.get("Content-Security-Policy")).toBe(
    "default-src 'none', frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  );
});
