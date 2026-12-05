import { expect, test } from "bun:test";

import { createRateLimiter } from "./rate-limit";
import type { RateLimitResult } from "./rate-limit";

const refused = (retryAfterSeconds: number): RateLimitResult => ({
  allowed: false,
  retryAfterSeconds,
});

test("fixed windows bound tracked buckets, null and shared overflow independently", () => {
  const allowed: RateLimitResult = { allowed: true };
  const cases: {
    name: string;
    steps: [number, string | null, RateLimitResult][];
  }[] = [
    {
      name: "fixed windows do not extend on accepted or refused takes",
      steps: [
        [0, "a", allowed],
        [500, "a", allowed],
        [500, "a", refused(2)],
        [1499, "a", refused(2)],
        [1500, "a", refused(1)],
        [2499, "a", refused(1)],
        [2500, "a", allowed],
        [2500, "a", allowed],
        [2500, "a", refused(3)],
      ],
    },
    {
      name: "null is distinct from strings and overflow and costs no tracked slot",
      steps: [
        [0, null, allowed],
        [0, null, allowed],
        [0, null, refused(3)],
        [0, "null", allowed],
        [0, "null", allowed],
        [0, "null", refused(3)],
        [0, "overflow", allowed],
        [0, "overflow", allowed],
        [0, "overflow", refused(3)],
        [0, "new-a", allowed],
        [0, "new-b", allowed],
        [0, "new-c", refused(3)],
        [0, "new-a", refused(3)],
        [2500, null, allowed],
      ],
    },
    {
      name: "live ids stay tracked and expired entries free slots before overflow",
      steps: [
        [0, "a", allowed],
        [1000, "b", allowed],
        [1000, "overflow-a", allowed],
        [1000, "overflow-b", allowed],
        [1000, "overflow-c", refused(3)],
        [1000, "a", allowed],
        [1000, "b", allowed],
        [2500, "c", allowed],
        [2500, "c", allowed],
        [2500, "c", refused(3)],
        [2500, "d", refused(1)],
        [3500, "d", allowed],
        [3500, "d", allowed],
        [3500, "e", allowed],
        [3500, "f", allowed],
        [3500, "g", refused(3)],
      ],
    },
  ];
  for (const entry of cases) {
    let now = 0;
    const limiter = createRateLimiter({
      limit: 2,
      windowMs: 2500,
      maxBuckets: 2,
      now: () => now,
    });
    for (const [time, id, result] of entry.steps) {
      now = time;
      expect(limiter.take(id), `${entry.name}: ${time}, ${id}`).toEqual(result);
    }
  }
});
