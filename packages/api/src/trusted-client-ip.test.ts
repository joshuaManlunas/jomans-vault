import { expect, test } from "bun:test";

import { resolveTrustedClientIp } from "@jomans-vault/auth";

test.each([
  { name: "comma list", values: ["203.0.113.7, 198.51.100.9"], ip: null },
  {
    name: "duplicate header",
    values: ["203.0.113.7", "203.0.113.7"],
    ip: null,
  },
  { name: "port suffix", values: ["203.0.113.7:443"], ip: null },
  { name: "malformed address", values: ["not-an-ip"], ip: null },
  { name: "missing header", values: [], ip: null },
  { name: "empty header", values: ["  "], ip: null },
  { name: "trimmed IPv4", values: [" 203.0.113.7 "], ip: "203.0.113.7" },
  {
    name: "IPv6 retains host bits",
    values: ["2001:DB8::aBcD"],
    ip: "2001:0db8:0000:0000:0000:0000:0000:abcd",
  },
  { name: "mapped IPv4", values: ["::ffff:203.0.113.7"], ip: "203.0.113.7" },
  { name: "hex mapped IPv4", values: ["::ffff:cb00:7107"], ip: "203.0.113.7" },
])("trusted client IP: $name", ({ values, ip }) => {
  const headers = new Headers({ "X-Forwarded-For": "198.51.100.9" });
  for (const value of values) {
    headers.append("CF-Connecting-IP", value);
  }
  expect(resolveTrustedClientIp(headers, ["cf-connecting-ip"])).toBe(ip);
});

test("invalid first trusted header falls through to the next valid header", () => {
  const headers = new Headers({
    "CF-Connecting-IP": "invalid",
    "X-Real-IP": "203.0.113.7",
    "X-Forwarded-For": "198.51.100.9",
  });
  expect(
    resolveTrustedClientIp(headers, ["cf-connecting-ip", "x-real-ip"])
  ).toBe("203.0.113.7");
});
