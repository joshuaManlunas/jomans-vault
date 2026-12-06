# Keep the newest 100 versions per secret and rate-limit secret writes per user

Every set, safe update and rollback appended an encrypted version of up to 64 KiB plus an audit event, with no cap, so one tenant could grow the shared Postgres volume without bound. We keep the newest 100 versions of each secret, deleting older ones in the same transaction that adds a version, and allow each owning user 300 secret writes (set, safe update, rollback, delete) per minute, shared by their session and all their API keys, returning `429` beyond that. Audit events are never pruned: they are the security record, and the write limit is what bounds their growth.

## Consequences

- Versions older than the newest 100 are gone: history no longer lists them and rolling back to them returns `404`.
- The bucket is the owning user rather than the API key, so minting more keys does not raise the budget.
- Counters live in each server process and reset on restart; a multi-process deployment multiplies the effective limit by its process count.
- Deleting and re-creating a key starts a new secret with its own 100 versions; only the write limit bounds that path.
