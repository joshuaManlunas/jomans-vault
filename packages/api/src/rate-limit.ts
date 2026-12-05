export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  /** Counts one request against `id` (null is its own shared bucket). */
  take: (id: string | null) => RateLimitResult;
}

interface Bucket {
  windowStart: number;
  count: number;
}

export const createRateLimiter = (options: {
  limit: number;
  windowMs: number;
  maxBuckets: number;
  now: () => number;
}): RateLimiter => {
  const buckets = new Map<string, Bucket>();
  let nullBucket: Bucket | undefined;
  let overflowBucket: Bucket | undefined;

  return {
    take(id) {
      const now = options.now();
      let bucket = id === null ? nullBucket : buckets.get(id);
      if (!bucket || now >= bucket.windowStart + options.windowMs) {
        bucket = { windowStart: now, count: 0 };
        if (id === null) {
          nullBucket = bucket;
        } else {
          for (const [key, tracked] of buckets) {
            if (now >= tracked.windowStart + options.windowMs) {
              buckets.delete(key);
            }
          }
          if (buckets.size < options.maxBuckets) {
            buckets.set(id, bucket);
          } else {
            if (
              !overflowBucket ||
              now >= overflowBucket.windowStart + options.windowMs
            ) {
              overflowBucket = bucket;
            }
            bucket = overflowBucket;
          }
        }
      }
      if (bucket.count >= options.limit) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((bucket.windowStart + options.windowMs - now) / 1000)
          ),
        };
      }
      bucket.count += 1;
      return { allowed: true };
    },
  };
};
