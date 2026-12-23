# jomans-vault

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines React, TanStack Start, Self, ORPC, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Start** - SSR framework with TanStack Router
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **oRPC** - End-to-end type-safe APIs with OpenAPI integration
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **Oxlint** - Oxlint + Oxfmt (linting & formatting)
- **Turborepo** - Optimized monorepo build system

## Install the jv CLI

With Git and [Bun](https://bun.sh) installed, clone this repository and run `./scripts/install-jv.sh` from the checkout. Run [`jv upgrade`](apps/fumadocs/content/docs/cli.mdx#upgrade) to update in place and `jv --version` to check the installed version. See [CLI installation](apps/fumadocs/content/docs/cli.mdx#install) for install locations and prebuilt binaries.

## Getting Started

First, install the dependencies:

```bash
bun install
```

## Database Setup

This project uses PostgreSQL with Drizzle ORM.

1. Make sure you have a PostgreSQL database set up.
2. Update your `apps/web/.env` file with your PostgreSQL connection details.

3. Generate a master key and put the resulting value in `apps/web/.env`:

```bash
VAULT_MASTER_KEY=$(openssl rand -base64 32)
```

Keep this key safe: losing it makes stored values unrecoverable.

4. Apply the committed migrations to your database:

```bash
bun run db:migrate
```

If your local database was created earlier with `db:push`, recreate it before `db:migrate`: run `bun run db:down`, then drop the volume or the database and start Postgres again.

Then, run the development server:

```bash
bun run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the fullstack application.

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@jomans-vault/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation; run `bun run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

Bun's automatic env loading is disabled in `bunfig.toml`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Deployment

### Docker Compose

- Target: web + server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: bun run docker:build
- Start: bun run docker:up
- Start (production): `bun run docker:up:prod` — web publishes on `127.0.0.1:3001` only; Postgres gets no host port
- Logs: bun run docker:logs
- Stop: bun run docker:down

The build and start scripts load `apps/web/.env` with Compose's `--env-file` option. This preserves a `VAULT_MASTER_KEY` stored only in that file when Compose resolves the service's environment entry; an exported shell value takes precedence. Both start scripts refuse to run when `VAULT_MASTER_KEY` is unset or empty. When invoking Compose directly to build or start the web service, also pass `--env-file apps/web/.env`; for startup, pass `-f docker-compose.yml -f docker-compose.key.yml`, adding `-f docker-compose.prod.yml` for production.

See [Deploy and back up](apps/fumadocs/content/docs/deploy.mdx) for production startup, database backups and restores, and keeping a separate backup of the master key.

Public variables are baked into web builds. Container networking values are overridden in `docker-compose.yml`.

For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).

## Git Hooks and Formatting

- Run checks: `bun run check`

## Project Structure

```
jomans-vault/
├── apps/
│   ├── cli/         # Compiled jv CLI (login, logout, link, run, ls, get, set, rm, history)
│   └── web/         # Fullstack application (React + TanStack Start)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── api/         # API layer / business logic
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run build`: Build all applications
- `bun run build:release`: Build the four platform binaries, Varlock plugin and checksums for a release
- `bun run build:cli`: Build `apps/cli/dist/jv`
- `bun run dev:web`: Start only the web application
- `bun run check-types`: Check TypeScript types across all apps
- `bun run db:push`: Push schema changes for disposable prototyping; use migrations for setup
- `bun run db:generate`: Generate database client/types
- `bun run db:migrate`: Run database migrations
- `bun run db:studio`: Open database studio UI
- `bun run check`: Run Oxlint and Oxfmt
- `bun run docker:build`: Build the Docker Compose images
- `bun run docker:up`: Build and start the Docker Compose stack
- `bun run docker:up:prod`: Build and start the production stack with web published on `127.0.0.1:3001` only and no Postgres host port
- `bun run docker:logs`: Tail logs from the Docker Compose stack
- `bun run docker:down`: Stop the Docker Compose stack

## Better Auth Schema Generation

After changing auth plugins or schema options, run `bun run auth:generate` from the project root. The script runs the Better Auth CLI through `varlock run` from the owning app directory, loading the auth instance from `src/services.ts`. Review the schema changes, then use your ORM's migration workflow to apply them.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for reporting issues, local setup, validation checks, and the pull request workflow.
