---
name: jv
description: Use secrets from a Joman's Vault with the jv CLI while keeping values out of your context. Use when a command needs secrets, env vars or tokens from the vault, when storing or rotating a secret, when a directory has a jv.json, or when the user mentions jv or jomans-vault.
---

# jv

`jv` is the CLI for a Joman's Vault: encrypted, versioned secrets grouped by project and environment.

The leading word is **inject**. Secret values travel from the vault into a process's environment and never pass through your context. Anything you read ends up in transcripts and logs, so you work with key names, versions and exit codes, and the processes work with the values.

## Steps

1. **Orient.** Run `jv ls`.
   - It finds the nearest `jv.json` walking upward from the current directory. Pass `--project <p> --env <e>` when no `jv.json` applies.
   - On a "No project and environment" error, ask the human for the slugs, then run `jv link <project> --env <env>`. Keys can't list projects, so ask rather than guess.
   - Done when you know the project, the environment and the key names that exist.
2. **Act.** Use the matching branch below.
3. **Verify.** Done when the exit code is 0 and, for writes, `jv ls` or `jv history <KEY>` shows the new version.

### Run a command that needs secrets

```sh
jv run -- bun run dev
```

- Everything after `--` is the child command. Vault values override inherited variables of the same name.
- The exit code is the child's. `127` means it couldn't start.
- Startup-control names (`PATH`, `NODE_OPTIONS`, `LD_PRELOAD`, `DYLD_*` and the like) are skipped, with a warning on stderr.
- This needs the key's `inject` permission.

Inject only into the command the task calls for. A command that prints its environment (`env`, `printenv`, `set`, debug dumps) turns injection into plaintext in your context.

### Store or rotate a secret

The value comes from the human or from a generator. Pipe it on stdin so it never appears in a command line or in your output:

```sh
openssl rand -hex 32 | tr -d '\n' | jv set SESSION_SECRET -
```

- `jv set KEY -` stores stdin byte for byte, including a trailing newline. Strip it with `tr -d '\n'`, or use `printf '%s'`.
- Keys match `^[A-Z_][A-Z0-9_]*$`. Values are UTF-8 text, at most 64 KiB.
- Without `-` and without a terminal, `set` exits 2.
- When the human must type the value, ask them to run `jv set KEY` in their own terminal, which prompts with hidden input.

Each write adds a version, so a wrong value can be rolled back from the web UI.

### Check a secret

`jv ls` shows kinds, versions and update times. `jv history <KEY>` shows who wrote each version and when. Neither prints values.

### Remove a secret

`jv rm <KEY>` deletes without a confirmation prompt. Run it only when the human has named the key to remove.

## Reading a value

The path to plaintext is `jv get`, `jv export` and the vault's export API. Reach for them only when the human explicitly asks you to see a value. When a task seems to need one, pass it to a process with `jv run` instead.

## When it fails

Fix exit-2 usage errors in your own arguments, such as a missing `-` on `set`. Every other failure below needs the human. Bring them the message and the request:

| Message says | Exit | Hand to the human |
| --- | --- | --- |
| No project and environment | 2 | Ask for the slugs, then run `jv link` (step 1). |
| No vault URL | 2 | Ask for the vault URL. `jv` takes it from `--url`, then `JV_URL`, then `jv.json`, then the last login. |
| Could not reach the vault | 1 | Confirm the URL in the message is right and the vault is up. |
| Not logged in, or the key was rejected | 1 | Run `jv login` (add `--project` and `--env` to pre-fill the scope). Approval happens in their browser with a pairing code from their terminal. |
| Lacks a permission or isn't scoped | 1 | Run `jv login` and approve the needed permission for this project and environment: `read` for `ls` and `history`, `inject` for `run`, `write` for `set`, `delete` for `rm`. |

A `403` means the key can't see the resource. It doesn't mean the resource is missing.

## MCP

When the `jv` MCP server is connected (`jv mcp`), its `run` and `list` tools are this skill's branches in tool form, with the same permissions. To store a value, use `jv set KEY -` on stdin. The MCP `set` tool and the remote `/api/mcp` `set_secret` tool take the value as an argument, which puts it in your context, transcripts and logs. Use them only when the human accepts that.

## Installing jv

Releases aren't published yet. Build from a checkout of `jomans-vault` with `bun run build:cli`, then put `apps/cli/dist/jv` on `PATH`. `jv help` and `jv <command> --help` are the full reference.
