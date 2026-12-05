# Changelog

All notable changes to Joman's Vault and the `jv` CLI are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-05

First stable release.

### Added

- `scripts/install-jv.sh` builds and installs `jv` from a checkout with Git and Bun: `git clone https://github.com/joshuaManlunas/jomans-vault && cd jomans-vault && ./scripts/install-jv.sh`. It installs to `$JV_INSTALL_DIR` (default `~/.local/bin`), keeps the existing `jv` if the build fails, and is re-run after `git pull` to update ([#117](https://github.com/joshuaManlunas/jomans-vault/pull/117)).

### Changed

- The docs lead with building from source and keep the release installer for machines without Bun ([#117](https://github.com/joshuaManlunas/jomans-vault/pull/117)).
- `jv mcp` reports version `1.0.0` in its MCP handshake ([#118](https://github.com/joshuaManlunas/jomans-vault/pull/118)).

## [0.1.0] - 2026-12-05

First published release, with binaries for macOS and Linux (x64 and arm64), the Varlock plugin and `SHA256SUMS`.

### Vault and API

- Envelope encryption with a per-project data key under `VAULT_MASTER_KEY` ([#15](https://github.com/joshuaManlunas/jomans-vault/pull/15), [#20](https://github.com/joshuaManlunas/jomans-vault/pull/20)).
- Projects, environments and encrypted, versioned secrets over `/api/v1` ([#17](https://github.com/joshuaManlunas/jomans-vault/pull/17), [#21](https://github.com/joshuaManlunas/jomans-vault/pull/21), [#24](https://github.com/joshuaManlunas/jomans-vault/pull/24)).
- List, remove, history, safe update and rollback for secrets ([#25](https://github.com/joshuaManlunas/jomans-vault/pull/25), [#28](https://github.com/joshuaManlunas/jomans-vault/pull/28)).
- Export an environment as JSON or dotenv, with bounded size and decryption concurrency ([#29](https://github.com/joshuaManlunas/jomans-vault/pull/29), [#95](https://github.com/joshuaManlunas/jomans-vault/pull/95)).
- Scoped API keys bound to project and environment IDs, for reads and writes ([#51](https://github.com/joshuaManlunas/jomans-vault/pull/51), [#52](https://github.com/joshuaManlunas/jomans-vault/pull/52), [#53](https://github.com/joshuaManlunas/jomans-vault/pull/53), [#98](https://github.com/joshuaManlunas/jomans-vault/pull/98)).
- Audit events over `/api/v1`, recording the acting API key ([#54](https://github.com/joshuaManlunas/jomans-vault/pull/54), [#110](https://github.com/joshuaManlunas/jomans-vault/pull/110)).
- Remote MCP endpoint at `/api/mcp` with `list_keys` and `set_secret`, a spec-compliant handshake, and body and rate limits ([#80](https://github.com/joshuaManlunas/jomans-vault/pull/80), [#111](https://github.com/joshuaManlunas/jomans-vault/pull/111), [#114](https://github.com/joshuaManlunas/jomans-vault/pull/114)).

### Web app

- Projects page, project page with an environment switcher and masked secrets table ([#35](https://github.com/joshuaManlunas/jomans-vault/pull/35), [#36](https://github.com/joshuaManlunas/jomans-vault/pull/36)).
- Add, reveal, edit and delete secrets; version history and rollback in a drawer ([#37](https://github.com/joshuaManlunas/jomans-vault/pull/37), [#38](https://github.com/joshuaManlunas/jomans-vault/pull/38), [#39](https://github.com/joshuaManlunas/jomans-vault/pull/39), [#42](https://github.com/joshuaManlunas/jomans-vault/pull/42)).
- API keys settings page and audit log page ([#55](https://github.com/joshuaManlunas/jomans-vault/pull/55), [#56](https://github.com/joshuaManlunas/jomans-vault/pull/56)).
- Home page, responsive header with a Docs link, and favicon ([#84](https://github.com/joshuaManlunas/jomans-vault/pull/84), [#86](https://github.com/joshuaManlunas/jomans-vault/pull/86), [#88](https://github.com/joshuaManlunas/jomans-vault/pull/88), [#101](https://github.com/joshuaManlunas/jomans-vault/pull/101)).

### `jv` CLI

- `jv login` with a browser approval page, pairing code and opt-in `inject` permission; `jv logout` revokes the machine's key ([#63](https://github.com/joshuaManlunas/jomans-vault/pull/63), [#64](https://github.com/joshuaManlunas/jomans-vault/pull/64), [#65](https://github.com/joshuaManlunas/jomans-vault/pull/65), [#66](https://github.com/joshuaManlunas/jomans-vault/pull/66), [#97](https://github.com/joshuaManlunas/jomans-vault/pull/97)).
- `jv link`, `jv run`, `jv ls`, `jv get`, `jv set`, `jv rm`, `jv history` and `jv export` ([#67](https://github.com/joshuaManlunas/jomans-vault/pull/67), [#68](https://github.com/joshuaManlunas/jomans-vault/pull/68), [#77](https://github.com/joshuaManlunas/jomans-vault/pull/77)).
- `jv mcp`, a local stdio MCP server ([#76](https://github.com/joshuaManlunas/jomans-vault/pull/76)).
- Varlock `jv()` plugin ([#77](https://github.com/joshuaManlunas/jomans-vault/pull/77)).
- Release binaries and `install.sh`, verified against `SHA256SUMS` ([#115](https://github.com/joshuaManlunas/jomans-vault/pull/115)).
- Installable `jv` agent skill ([#103](https://github.com/joshuaManlunas/jomans-vault/pull/103), [#116](https://github.com/joshuaManlunas/jomans-vault/pull/116)).

### Security

- Runtime-control environment variables are blocked from secret writes and command injection ([#96](https://github.com/joshuaManlunas/jomans-vault/pull/96)).
- CLI login requests are rate-limited and old rows are deleted ([#99](https://github.com/joshuaManlunas/jomans-vault/pull/99)).
- Trusted client IP headers for rate limits and audit events ([#112](https://github.com/joshuaManlunas/jomans-vault/pull/112)).

### Deployment and docs

- Production Docker Compose with the database and web port off the public interface, a Dokploy stack, and a VPS deployment and backup guide ([#75](https://github.com/joshuaManlunas/jomans-vault/pull/75), [#82](https://github.com/joshuaManlunas/jomans-vault/pull/82), [#83](https://github.com/joshuaManlunas/jomans-vault/pull/83), [#100](https://github.com/joshuaManlunas/jomans-vault/pull/100)).
- Docs site with quickstarts, security model, CLI reference, generated API reference and a post-deploy MCP check ([#78](https://github.com/joshuaManlunas/jomans-vault/pull/78), [#79](https://github.com/joshuaManlunas/jomans-vault/pull/79), [#85](https://github.com/joshuaManlunas/jomans-vault/pull/85), [#87](https://github.com/joshuaManlunas/jomans-vault/pull/87), [#113](https://github.com/joshuaManlunas/jomans-vault/pull/113)).

[1.0.0]: https://github.com/joshuaManlunas/jomans-vault/compare/v0.1.0...v1.0.0
[0.1.0]: https://github.com/joshuaManlunas/jomans-vault/releases/tag/v0.1.0
