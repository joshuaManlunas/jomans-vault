# Vault HTTP recipes

## Get a scoped credential

For a direct request, first check `[ -n "${JV_API_KEY:-}" ]`, then check for a readable, nonempty mode-`0600` file at `${XDG_CONFIG_HOME:-$HOME/.config}/jv/api-key`. Check presence without printing the credential. For a connected client, reuse a working stored credential or bind the existing key through the client's private credential mechanism.

If you need a key, name the exact vault, project and environment. Ask the user to create it at `<vault>/settings/api-keys` with `read` for listing, `write` for storing, or both for both operations. Accept the key through a private prompt or local hidden input. Never ask for a key in chat.

- In T3 Code, use `request_secret` with the API keys page as `url` and the scope and permissions in `reason`. Use `delivery: "file"` for shell calls. Set `key_file` in the recipe to the returned path, or, if persistence is needed, create the destination directory under `umask 077` and copy the prompt file with `install -m 600 "$prompt_file" "$key_file"` to the default path. Clear any stale `JV_API_KEY` when switching to the file. Use `delivery: "secretRef"` for remote registration.
- Without a private prompt, have the user run this hidden-input command in their own terminal so `stty` has a TTY. When replacing a revoked key, remove the stale file first. The command checks for an existing file before prompting and restores terminal echo on exit.

```sh
(
  set +x
  umask 077
  d="${XDG_CONFIG_HOME:-$HOME/.config}/jv"
  mkdir -p "$d" || exit
  [ ! -e "$d/api-key" ] || { printf 'Key file already exists: %s\n' "$d/api-key" >&2; exit 1; }
  trap 'stty echo' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  stty -echo || exit
  printf 'Vault API key: '
  IFS= read -r k || exit
  stty echo
  printf '\n'
  [ -n "$k" ] || exit 1
  set -C
  printf '%s' "$k" > "$d/api-key"
)
```

Tell the user where the file lives. Revoke the key on the same API keys page to retire it, then remove the saved copy.

## Register remote MCP or call it directly

Use Streamable HTTP at `<vault>/api/mcp` with Bearer authentication. In T3 Code, pass `server: { url: "<vault>/api/mcp", headers: { Authorization: { secretRef, prefix: "Bearer " } } }` to `t3_mcp_server_update`. In other clients, bind the header to a private credential or host environment variable. Check that the client discovers the two tools below. If it loads servers only at startup, ask the user to reload. Use the direct recipe for writes with private values, since the connected `set_secret` tool takes the value as an argument.

| Remote tool | Arguments | Successful structured result |
| --- | --- | --- |
| `list_keys` | `project`, `environment` | `{keys: [{key, kind, version, updatedAt}]}` |
| `set_secret` | `project`, `environment`, `key`, `value` | `{key, version}` |

Direct calls use stateless JSON-RPC 2.0 POST. Send the headers below and omit `Origin`. If using `x-api-key`, send it in place of `Authorization`. Call `tools/call` directly with no `initialize` exchange or session ID.

Set the three target variables for the intended scope. Load these functions in Bash or zsh with tracing off. Use `jq -e` to fail on RPC or tool errors, including errors returned with HTTP 200. With Bun, Node or Python instead of jq, JSON-encode the request and read the write value from stdin. Parse the response, exit nonzero for `error` or `result.isError`, and emit only `result.structuredContent` on success.

```bash
set +x
vault='https://vault.example.com'
project='my-app'
environment='development'
key_file="${XDG_CONFIG_HOME:-$HOME/.config}/jv/api-key"

vault_mcp() (
  set -o pipefail
  key=${JV_API_KEY:-}
  if [ -z "$key" ] && [ -f "$key_file" ] && [ -r "$key_file" ]; then
    mode=$(stat -L -f '%Lp' "$key_file" 2>/dev/null) ||
      mode=$(stat -L -c '%a' "$key_file" 2>/dev/null) || mode=
    [ "$mode" = 600 ] || { printf 'Vault API key file must have mode 0600: %s\n' "$key_file" >&2; exit 1; }
    key=$(<"$key_file")
  fi
  case "$key" in ''|*[^A-Za-z0-9_-]*) printf '%s\n' 'Missing or invalid Vault API key' >&2; exit 1;; esac
  unset JV_API_KEY
  curl --disable -sS --config <(printf 'header = "Authorization: Bearer %s"\n' "$key") \
    --dump-header >(awk 'tolower($1)=="retry-after:" {print}' >&2) \
    -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
    -H 'MCP-Protocol-Version: 2025-11-25' --data-binary @- "${vault%/}/api/mcp" |
    jq -ce 'if .error then ("\(.error.code) \(.error.message)\n" | halt_error)
      else .result | if .isError then (.content[0].text | halt_error) else .structuredContent end end'
)
vault_list() {
  jq -cn --arg project "$project" --arg environment "$environment" \
    '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"list_keys",arguments:{$project,$environment}}}' | vault_mcp
}
vault_set() {
  jq -csR --arg project "$project" --arg environment "$environment" --arg key "$1" \
    '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"set_secret",arguments:{$project,$environment,$key,value:.}}}' | vault_mcp
}
# List with vault_list. Store with vault_set KEY < /private/path/to/value-file.
```

## HTTP errors

| Response | Meaning and recovery |
| --- | --- |
| Exit `4`, no output | Empty response body, usually a redirect (wrong scheme or host). Check the vault URL. |
| `401`, `-32001`, `WWW-Authenticate: Bearer` | Check the chosen credential and vault. Replace a revoked or expired key. |
| `403`, `-32600` | Remove the `Origin` header. It is rejected before authentication. |
| `413`, `-32600` | The serialized body exceeds 128 KiB. Check the value and JSON encoding overhead. |
| `429`, `-32000` | Wait the `Retry-After` seconds. Limits are 120/min per key and 30/min per IP for failed auth. |
| `200`, `result.isError: true` | For `Forbidden`, check scope and permission. For `Not found`, check both slugs. For `Invalid input` or the reserved-name message, correct the indicated arguments. |
