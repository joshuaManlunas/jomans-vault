# About jomans-vault

jomans-vault is a self-hosted secret store for developers and their coding agents.

It keeps API keys, tokens, database URLs and other secrets out of `.env` files and chat logs. Values live encrypted in your own vault, organised by project and environment (for example `my-app` / `production`), and are handed out only to the people, machines and agents you allow.

## What it is used for

- **Replacing `.env` files.** Store each environment's secrets once and run commands with them injected: `jv run -- bun run dev`. Nothing is written to disk.
- **Giving coding agents safe access.** Issue an agent a scoped API key limited to specific projects, environments and permissions. With `read` it sees only key names and metadata; add `inject` and it can run trusted commands with the values injected, without putting them in its own context.
- **Managing secrets from the terminal.** `jv ls`, `jv get`, `jv set`, `jv rm` and `jv history` list, read, store, remove and inspect secrets and their versions.
- **Loading secrets into app config.** The Varlock plugin resolves vault values directly in a `.env.schema`.
- **Seeing who touched what.** An audit log records every write, reveal, export and key change. It never records secret values.

## How it fits together

| Part | What it does |
| --- | --- |
| Web app | Sign in, manage projects, environments, secrets and API keys, approve `jv login` requests, read the audit log |
| `jv` CLI | Log a machine in, read and write secrets, run commands with secrets injected, start a local MCP server |
| HTTP API | Versioned REST API with an OpenAPI spec, for scripts and integrations |
| MCP endpoint | Lets MCP-capable agents list keys and set secrets over HTTP with a scoped key |
| Varlock plugin | Resolves `jv()` values inside a Varlock schema |
| Docs site | The official documentation, a [Fumadocs](https://fumadocs.dev) app in `apps/fumadocs`: quickstarts, CLI reference, security model and an API reference generated from the OpenAPI spec |

## Official documentation

The repo ships its own documentation site in `apps/fumadocs`. Run it locally with `cd apps/fumadocs && bun run dev` and open http://localhost:4000, or deploy it alongside the vault with `docker-compose.docs.yml`. The pages live as MDX in `apps/fumadocs/content/docs/`, so the links below also work straight from GitHub.

## Security in one paragraph

Each project has its own data key, wrapped with AES-256-GCM under a master key that only the server holds. Every secret version is encrypted with that project key. API keys act for the user who created them and are limited to the projects, environments and permissions picked at creation. Only the `reveal` and `inject` permissions return plaintext, and a new key starts with `read` only. The full details and limits are in the [security model](apps/fumadocs/content/docs/security-model.mdx).

## Where to go next

- [README](README.md): set up and run the vault locally
- [Quickstart](apps/fumadocs/content/docs/quickstart.mdx): store a secret and run your first command with it
- [Agent quickstart](apps/fumadocs/content/docs/agent-quickstart.mdx): give a coding agent scoped access
- [CLI reference](apps/fumadocs/content/docs/cli.mdx): every `jv` command
- [Deploy and back up](apps/fumadocs/content/docs/deploy.mdx): run it in production
- [Contributing](CONTRIBUTING.md): report issues, run checks locally, and open a pull request

Licensed under the [MIT License](LICENSE).
