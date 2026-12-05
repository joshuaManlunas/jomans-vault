---
name: jv
description: Joman's Vault secrets via the jv CLI, MCP or HTTP. Use when the user mentions jv or jomans-vault, a project has jv.json, a command needs vault secrets, a .env file should move into the vault, a vault secret is stored, rotated or removed, or a vault MCP connection or API key is needed.
---

# Joman's Vault

**Inject** secret values directly into the process that needs them. Stream writes from the source to the vault. Keep all secret values, including API keys, out of chat, agent context, tool arguments, process argv and logs. Work with target slugs, key names, versions and exit codes.

## 1. Resolve the target and choose a transport

- Start in the intended project directory. Check for connected vault MCP tools, `command -v jv`, and the nearest `jv.json` by walking up from that directory. The file contains `{"project":"<slug>","env":"<slug>","url":"<optional>"}`. `--project` and `--env` override their fields independently.
- The CLI resolves the vault URL from `--url`, `JV_URL`, the linked URL, then the last login's `config.json`. For HTTP, pass the resolved vault base URL explicitly. If the target is unknown, ask for the URL and exact slugs. Send the user to `<vault>/projects` to find or create the project and environment.
- For one-shot command injection, use a connected stdio `run` tool or the CLI. Use the CLI for dev servers. When login is needed, request one approval covering the whole task, including seed writes.
- For metadata or writes, reuse a suitable connected tool or installed CLI with working credentials. Use direct HTTP for metadata or stdin-based writes when it saves CLI setup. For history, reveal or deletion, use the CLI.
- Read [HTTP.md](HTTP.md) before calling `/api/mcp` directly, registering remote MCP or asking for an HTTP API key.

Done when the vault URL, project, environment, operations and transport are known.

## 2. Onboard a project

1. Resolve or install `jv` as described below.
2. Have the user confirm or create the project and environment at `<vault>/projects` before login, including when `jv.json` already exists. `jv link` writes local config without checking the server. Login can preselect only targets that exist.
3. From the project root, run `"$jv_bin" link <project> --env <env> --url <vault>` with the confirmed slugs and URL. The generated `jv.json` is safe to commit.
4. Run one login for the whole task with `read`, `write` and `inject` using the instructions below.
5. Seed required keys from `.env` or `.env.local` using [SEED.md](SEED.md). Compare only names against `.env.example` or the codebase's environment references.
6. Compare `"$jv_bin" ls` against the required names with explicit target flags, or probe injection from an empty directory as below. The CLI's Bun runtime and dev tools such as Next.js and Vite can load `.env.local`, so dev server readiness alone is insufficient. After verifying every required key, ask the user whether to retire `.env.local`.
7. Wrap only local dev scripts with `jv run -- ...`. Keep `build`, `start` and CI as configured. CLI credentials require login and have no non-interactive environment-variable override.

```sh
(
  probe_dir=$(mktemp -d) || exit
  trap 'rmdir "$probe_dir"' EXIT
  cd "$probe_dir" || exit
  env -i PATH="$PATH" HOME="$HOME" XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-}" \
    DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-}" XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-}" \
    "$jv_bin" run --url "$vault" --project "$project" --env "$environment" -- /bin/sh -c '
      failed=0
      for key do
        if ! printenv "$key" >/dev/null; then
          printf "Missing: %s\n" "$key" >&2
          failed=1
        fi
      done
      exit "$failed"
    ' sh DATABASE_URL SESSION_SECRET
)
```

### Resolve or install the CLI

```sh
jv_bin=$(command -v jv || echo "$HOME/.local/bin/jv")
```

Use the absolute path when `jv` is off `PATH`, including for an MCP `command`. Stock macOS omits `~/.local/bin` from `PATH`.

If the binary is missing, install a published GitHub release on macOS or glibc Linux (x64 or arm64).

```sh
curl -fsSL https://raw.githubusercontent.com/joshuaManlunas/jomans-vault/main/install.sh | sh
```

Use `JV_VERSION` to pin a release and `JV_INSTALL_DIR` to choose the install directory. If the installer reports `failed to download` for a missing release or asset, use an existing checkout or clone `https://github.com/joshuaManlunas/jomans-vault.git`. From its root, run the following.

```sh
bun install --frozen-lockfile && bun run build:cli &&
  install -d "$HOME/.local/bin" && install -m 755 apps/cli/dist/jv "$HOME/.local/bin/jv"
```

Resolve `jv_bin` again after installation, or set it to the absolute installed path if using a custom directory. Confirm with `"$jv_bin" help`.

### Authenticate the CLI

For one-off operations, pass target flags and reuse a stored login that covers the operation. Credentials from `jv login` live in the OS keychain or a private file fallback. When starting a login, confirm the target exists at `<vault>/projects` first.

```sh
"$jv_bin" login --url "$vault" --project "$project" --env "$environment" --no-browser
```

Run it as a background job if the harness supports following stderr. Relay the approval URL and pairing code promptly and wait for successful completion. Otherwise have the user run it in their terminal. Approval expires in five minutes. Omit `--no-browser` to open the browser automatically.

Each vault URL has one CLI credential on this machine. A new login replaces it locally and leaves the old key active. Have the user select every project and environment this machine uses on that vault, then revoke the superseded key at `<vault>/settings/api-keys` after the new login works. The form starts with only `read` checked. Use the permissions required across the selected targets and operations.

| Operation                      | Permission |
| ------------------------------ | ---------- |
| `jv ls`, `jv history KEY`      | `read`     |
| `jv set KEY -`                 | `write`    |
| `jv run -- <cmd>`, `jv export` | `inject`   |
| `jv get KEY`                   | `reveal`   |
| `jv rm KEY`                    | `delete`   |

Done when the binary runs, the target is linked or explicit, and you can proceed with the stored login or the new login reports success. Verify access through the requested operation.

## 3. Perform the requested operation

### Run or check

```sh
"$jv_bin" run -- bun run dev
```

Place target flags before `--`. Vault values override inherited variables in the child. Reserved runtime-control names such as `PATH`, `NODE_OPTIONS`, `LD_PRELOAD` and `DYLD_*` are skipped with a warning and inherited values are preserved. Injection and export are capped at 1,000 secrets or 4 MiB of stored bytes. `run` returns the child's exit code, `128 + signal` if killed, or `127` if the child fails to start.

Use trusted commands that keep their environment and credentials out of output. Keep `get` and `export` for explicitly authorized plaintext handling. Use `ls` for names, kinds, versions and update times, and `history` for version authors and timestamps.

### Store, rotate or remove

```sh
openssl rand -hex 32 | tr -d '\n' | "$jv_bin" set SESSION_SECRET -
```

`jv set KEY -` preserves stdin bytes, including newlines, up to 65,536 bytes of UTF-8. Use `printf '%s'` when supplying text without an added newline. Keys match `^[A-Z_][A-Z0-9_]*$` and are 1–255 characters. Vault rejects reserved runtime-control names on write.

Use [SEED.md](SEED.md) to import dotenv values. When there is no source file, generate values the application can accept or use the user's private input. The user can run `jv set KEY` in their terminal for hidden input.

`jv rm KEY` deletes immediately. Use it for the exact key the user asked to remove.

### Connect stdio MCP

Register `{"command":"jv","args":["mcp"]}` with the client. Use the resolved absolute binary path for `command` if the client's `PATH` omits `jv`. Supply `--project`, `--env` and `--url` in `args` if the client starts outside the linked directory. The server re-resolves the target and stored CLI credential on every call. In T3 Code, use `t3_mcp_server_update`.

The `list` and `run` tools use the permissions of their CLI equivalents. Use the stdio `run` tool only for one-shot commands. It ignores stdin and sends `SIGKILL` at `timeoutSeconds` (default 120, max 600). Pass an argv array such as `{"command":["bun","test"]}` and check `exitCode` and `timedOut`. Start dev servers with `jv run`. The `set` tool takes the value as a tool argument. Use the CLI's stdin path for private values.

## 4. Verify the requested result

- Metadata checks pass when the requested listing or history returns for the resolved target. An empty list is a valid result.
- Writes pass when each requested key has an acknowledged new version. The CLI prints it on stderr. Use this acknowledgment with write-only credentials.
- Injection passes when the intended trusted command starts and produces its expected result. Use its exit status for a one-shot command or its readiness signal for a service.
- Deletion passes when the CLI acknowledges removal of the named key.
- MCP registration passes when the client discovers the tools. If the client loads servers only at startup, ask the user to reload. Verify access through the requested scoped operation, or through a listing when the credential includes `read`.

Fix CLI usage errors in the arguments. For an unreachable vault, verify the resolved URL. For a rejected key or insufficient scope, repeat login with the corrected target and permissions.

On a reported `409` version conflict, retry the intended write. If a write's outcome is unknown, reconcile its version before retrying. To retire the CLI credential, run `jv logout --url <vault>` and check for revocation errors.
