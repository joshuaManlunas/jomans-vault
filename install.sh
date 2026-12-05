#!/bin/sh
set -eu

fail() {
    printf 'jv install: %s\n' "$1" >&2
    exit 1
}

temp_dir=
install_temp=
cleanup() {
    if [ -n "$install_temp" ]; then
        rm -f "$install_temp" 2>/dev/null || :
    fi
    if [ -n "$temp_dir" ]; then
        rm -rf "$temp_dir" 2>/dev/null || :
    fi
}
trap cleanup 0
trap 'fail "interrupted"' HUP INT TERM

version=${JV_VERSION:-}
case "$version" in
    '') ;;
    v?*)
        case "${version#v}" in
            *[!0-9A-Za-z._-]*) fail "invalid JV_VERSION" ;;
        esac
        ;;
    *) fail "invalid JV_VERSION" ;;
esac

system=$(uname -s 2>/dev/null) || fail "failed to detect operating system"
machine=$(uname -m 2>/dev/null) || fail "failed to detect architecture"
unsupported="unsupported platform $system/$machine; supported: darwin-arm64, darwin-x64, linux-x64, linux-arm64"
case "$system" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "$unsupported" ;;
esac
case "$machine" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=x64 ;;
    *) fail "$unsupported" ;;
esac
asset=jv-$os-$arch

command -v curl >/dev/null 2>&1 || fail "need curl"
if command -v sha256sum >/dev/null 2>&1; then
    hasher=sha256sum
elif command -v shasum >/dev/null 2>&1; then
    hasher=shasum
else
    fail "need sha256sum or shasum"
fi

base=https://github.com/joshuaManlunas/jomans-vault/releases/latest/download
if [ -n "$version" ]; then
    base=https://github.com/joshuaManlunas/jomans-vault/releases/download/$version
fi
temp_dir=$(mktemp -d "${TMPDIR:-/tmp}/jv-install.XXXXXX" 2>/dev/null) || fail "failed to create temporary directory"
for file in "$asset" SHA256SUMS; do
    curl -fsSL --proto '=https' --proto-redir '=https' --tlsv1.2 -o "$temp_dir/$file" "$base/$file" 2>/dev/null || fail "failed to download $base/$file"
done

expected=$(awk -v asset="$asset" '$2 == asset { print $1 }' "$temp_dir/SHA256SUMS" 2>/dev/null) || fail "failed to read SHA256SUMS"
[ -n "$expected" ] || fail "no checksum for $asset"
case "$expected" in
    *[!0-9a-f]*) fail "checksum mismatch for $asset" ;;
esac
[ "${#expected}" -eq 64 ] || fail "checksum mismatch for $asset"
if [ "$hasher" = sha256sum ]; then
    actual=$(sha256sum "$temp_dir/$asset" 2>/dev/null) || fail "failed to hash $asset"
else
    actual=$(shasum -a 256 "$temp_dir/$asset" 2>/dev/null) || fail "failed to hash $asset"
fi
actual=${actual%% *}
[ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"

install_dir=${JV_INSTALL_DIR:-${HOME:?}/.local/bin}
case "$install_dir" in
    /*) target_dir=$install_dir ;;
    *) target_dir=./$install_dir ;;
esac
mkdir -p "$target_dir" 2>/dev/null || fail "failed to create install directory $install_dir"
[ ! -d "$target_dir/jv" ] || fail "$install_dir/jv is a directory; remove it or choose another JV_INSTALL_DIR"
install_temp=$(mktemp "$target_dir/.jv.XXXXXX" 2>/dev/null) || fail "failed to create install file in $install_dir"
cp "$temp_dir/$asset" "$install_temp" 2>/dev/null || fail "failed to copy $asset"
chmod 0755 "$install_temp" 2>/dev/null || fail "failed to make jv executable"
mv -f "$install_temp" "$target_dir/jv" 2>/dev/null || fail "failed to install jv in $install_dir"
install_temp=

printf 'Installed jv to %s/jv\n' "$install_dir"
case ":${PATH:-}:" in
    *:"$install_dir":*) ;;
    *) printf "%s is not on your PATH. Add it with: export PATH=\"%s:\$PATH\"\n" "$install_dir" "$install_dir" ;;
esac
