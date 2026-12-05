# Seed selected dotenv values

Use Bash or Zsh with tracing off. This recipe uses `util.parseEnv` in Node 20.12+ or Bun for literal assignments, including quoted multiline values. If the project expands references or uses a different dotenv dialect, substitute its parser. Treat `.env`, `.env.local` and other dotenv files as data.

```bash
vault_dotenv() {
  "$(command -v node || command -v bun)" -e '
    const [file, ...selectors] = process.argv.slice(1);
    const env = require("node:util").parseEnv(require("node:fs").readFileSync(file, "utf8"));
    if (!selectors.length) {
      for (const key of Object.keys(env).sort()) console.log(JSON.stringify(key));
    }
    for (const selector of selectors) {
      const [source, ...destination] = selector.split("=");
      const key = destination.length ? destination.join("=") : source;
      if (!Object.hasOwn(env, source)) {
        console.error("Missing: " + source);
        process.exitCode = 1;
        continue;
      }
      console.log(JSON.stringify({key, value: env[source]}));
    }
  ' -- "$@"
}
vault_dotenv .env  # List sorted source names only.
```

Compare the names against `.env.example` or environment references in the code. Set `vault`, `project` and `environment` for the target. For `transport=http`, load the functions in [HTTP.md](HTTP.md). For `transport=cli`, use the resolved `jv_bin` and a login with `write` permission. Replace the example file and key arguments below. Use `KEY` to keep the name or `SRC=DEST` to rename it. Pass key arguments to `vault_dotenv` only inside the pipeline.

```bash
(
  set +x
  set -o pipefail
  transport=cli
  jv_bin=${jv_bin:-$(command -v jv || echo "$HOME/.local/bin/jv")}
  failed=0
  vault_dotenv .env DATABASE_URL NEXT_PUBLIC_SITE_URL=VITE_SITE_URL SESSION_SECRET | {
    while IFS= read -r entry; do
      name=$(printf '%s' "$entry" | jq -er .key) || exit 1
      if [ "$transport" = cli ]; then
        if receipt=$(printf '%s' "$entry" | jq -j .value |
          "$jv_bin" set "$name" - --url "$vault" --project "$project" --env "$environment" 2>&1); then
          version=${receipt##*'(version '}
          version=${version%').'}
          case "$version" in
            ''|*[^0-9]*) ;;
            *) jq -cn --arg key "$name" --argjson version "$version" '{$key,$version}' && continue ;;
          esac
        fi
      elif printf '%s' "$entry" | jq -j .value | vault_set "$name" 2>/dev/null; then
        continue
      fi
      printf 'Failed to store: %s\n' "$name" >&2
      failed=1
    done
    exit "${failed:-0}"
  }
)
```

Stdout contains only `{key,version}` receipts. Stderr names missing or rejected keys. The loop processes every selection and exits nonzero if any key is missing or fails to store. Verify every requested key has a receipt before retiring the source file.
