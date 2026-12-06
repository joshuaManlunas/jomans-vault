# Contributing to jomans-vault

Thanks for your interest in contributing to `jomans-vault`. This repository is maintained by `joshuaManlunas` and licensed under the [MIT License](LICENSE).

## Reporting bugs and proposing features

Open a [GitHub issue](https://github.com/joshuaManlunas/jomans-vault/issues) to report a bug or propose a feature. Search existing issues first to avoid duplicates, and include clear reproduction steps or context.

New issues are triaged by the maintainer using the repository's triage label vocabulary (see [docs/agents/triage-labels.md](docs/agents/triage-labels.md) and [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md)):

- `needs-triage` — maintainer needs to evaluate the issue
- `needs-info` — waiting on the reporter for more information
- `ready-for-human` / `ready-for-agent` — scoped and ready to implement
- `wontfix` — will not be actioned

## Security vulnerabilities

Do **not** open a public issue for security vulnerabilities. Report them privately via GitHub's **"Report a vulnerability"** (private security advisory) under the repository's **Security** tab.

## Pull request workflow

Direct pushes to `main` are not allowed. Every change lands through a pull request and requires approval from the maintainer (`joshuaManlunas`).

1. Fork the repository and create a branch from `main`.
2. Keep PRs focused — one change per PR.
3. Write clear commit messages and a PR description explaining **what** changed and **why**, and link the related issue (for example, `Closes #123`).
4. Make sure all local validation checks pass before opening or updating the PR.

## Local setup

1. Install dependencies with [Bun](https://bun.sh):

   ```bash
   bun install --frozen-lockfile
   ```

2. Create `apps/web/.env` matching [`apps/web/.env.schema`](apps/web/.env.schema) (validated by Varlock). Required values:
   - `NODE_ENV` (`development` or `test`)
   - `BETTER_AUTH_SECRET` (32+ characters)
   - `BETTER_AUTH_URL` (e.g. `http://localhost:3001`)
   - `DATABASE_URL` (`postgresql://postgres:password@localhost:5432/jomans-vault` for the local Docker Compose Postgres)
   - `VAULT_MASTER_KEY` (base64 for 32 bytes, e.g. `openssl rand -base64 32`; not required by Varlock when `NODE_ENV=test`, though the server refuses to start without a valid key)

3. Start PostgreSQL and apply migrations:

   ```bash
   bun run db:start
   bun run db:migrate
   ```

   Schema changes go through `bun run db:generate` followed by `bun run db:migrate`.

4. Start the web dev server with `bun run dev:web` (port `3001`) or all apps with `bun run dev`. See [README.md](README.md) for the full list of scripts.

## Validation

A PR must pass these checks from the repository root:

```bash
bun run check        # Oxlint + Oxfmt (use `bunx ultracite fix` to auto-format)
bun run check-types  # TypeScript type checks
bun run build        # Build all apps and packages
bun run test         # Test suites across packages
```

If you change `install.sh` or `scripts/install-jv.sh`, also run `shellcheck install.sh scripts/install-jv.sh`; CI runs it in the same required `checks` job.

- Crypto tests need no database. API and CLI tests require local Postgres (`bun run db:start`); CLI tests use `JV_TEST_KEYCHAIN` and never touch your real keychain.
- Any change to `jv help` must also update [`apps/fumadocs/content/docs/cli.mdx`](apps/fumadocs/content/docs/cli.mdx), which the CLI help test enforces.

## Code standards and tests

- Follow the code standards in [AGENTS.md](AGENTS.md) (Ultracite: Oxlint + Oxfmt). Run `bunx ultracite fix` to auto-format.
- Add focused tests that would fail if the behaviour broke.

## License

By contributing to `jomans-vault`, you agree that your contributions are licensed under the repository's [MIT License](LICENSE).
