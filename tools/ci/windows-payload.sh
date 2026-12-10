#!/usr/bin/env bash
# tools/ci/windows-payload.sh IMAGE VERSION COMMIT OUT_DIR
# The Windows files of a release, made from the image that was smoke tested: the image's /app folder is copied out of
# it (nothing of the image is run), tools/windows/payload.mjs adds node.exe and the service wrapper by their pinned
# hashes, and the folder is packed as OUT_DIR/omatalous-VERSION-windows-x64.tar.gz. That one file is what the Windows
# runner builds the installer from, what the release publishes for updates, and what is signed.
# The archive is the same for the same input: sorted names, no owner, the time of the commit, gzip without a name.
# The smoke test (tools/ci/smoke-image.sh) is what reads the image's version and commit; this runs after it.
# Needs docker, node (22 or later) and GNU tar.
set -euo pipefail
image=$1 version=$2 commit=$3 out=$4
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
fail() { echo "windows-payload: $*" >&2; exit 1; }

[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "the version is \"$version\", not X.Y.Z"
[[ $commit =~ ^[0-9a-f]{40}$ ]] || fail "the commit is \"$commit\""
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

id=$(docker create "$image") || fail "could not make a container of $image"
docker cp "$id:/app" "$work/app" >/dev/null || { docker rm "$id" >/dev/null; fail "could not copy /app out of $image"; }
docker rm "$id" >/dev/null

VERSION=$version COMMIT=$commit node "$root/tools/windows/payload.mjs" "$work/payload" --cache "$work/cache" --app "$work/app"
mkdir -p "$out"
file=$out/omatalous-$version-windows-x64.tar.gz
when=$(git -C "$root" log -1 --format=%cI "$commit" 2>/dev/null || echo "2020-01-01T00:00:00Z")
# plain ustar: the updater's own reader (apps/server/src/modules/tar.ts) takes nothing else
tar -C "$work/payload" --format=ustar --sort=name --owner=0 --group=0 --numeric-owner --mtime="$when" -cf - . | gzip -n -9 >"$file"
echo "windows-payload: $file, $(($(stat -c %s "$file") / 1024 / 1024)) MB, SHA-256 $(sha256sum "$file" | cut -d' ' -f1)"
