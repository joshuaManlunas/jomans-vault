import { fetch as request } from "bun";

// Only the test executable redirects requests. The installed CLI has no
// environment or command-line override for the repository it trusts.
globalThis.fetch = Object.assign(
  (input: string | URL | Request, init?: BunFetchRequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return request(
      `${process.env.FIXTURE_ORIGIN}/${encodeURIComponent(url)}`,
      init
    );
  },
  { preconnect: request.preconnect }
);

await import("../index");
