#!/bin/sh
set -eu

fail() {
    printf 'jv install: %s\n' "$1" >&2
    exit 1
}

command -v bun >/dev/null 2>&1 || fail "need bun; install it from https://bun.sh"
repo_root=$(CDPATH='' cd -P -- "$(dirname -- "$0")/.." && pwd) || fail "failed to locate the repository"

(
    cd "$repo_root" || fail "failed to enter the repository"
    bun install --frozen-lockfile || fail "failed to install dependencies"
    bun run build:cli || fail "failed to build jv"
)

install_dir=${JV_INSTALL_DIR:-${HOME:?}/.local/bin}
case "$install_dir" in
    /*) target_dir=$install_dir ;;
    *) target_dir=./$install_dir ;;
esac
dest=$target_dir/jv
mkdir -p "$target_dir" 2>/dev/null || fail "failed to create install directory $install_dir"
[ ! -d "$dest" ] || fail "$install_dir/jv is a directory; remove it or choose another JV_INSTALL_DIR"

install_temp=$(mktemp "$target_dir/.jv.XXXXXX" 2>/dev/null) || fail "failed to create install file in $install_dir"
trap 'rm -f "$install_temp" 2>/dev/null || :' 0
trap 'fail "interrupted"' HUP INT TERM
cp "$repo_root/apps/cli/dist/jv" "$install_temp" 2>/dev/null || fail "failed to copy the built jv"
chmod 0755 "$install_temp" 2>/dev/null || fail "failed to make jv executable"
mv -f "$install_temp" "$dest" 2>/dev/null || fail "failed to install jv in $install_dir"
trap - 0
"$dest" help >/dev/null || fail "installed jv failed its help check"

printf 'Installed jv to %s/jv\n' "$install_dir"
case ":${PATH:-}:" in
    *:"$install_dir":*) ;;
    *) printf "%s is not on your PATH. Add it with: export PATH=\"%s:\$PATH\"\n" "$install_dir" "$install_dir" ;;
esac
