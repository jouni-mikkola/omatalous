#!/usr/bin/env bash
# tools/ci/windows-sign.sh DIR VERSION COMMIT
# The publish job's Windows step. DIR holds the two files the Windows runner passed (the artifact windows-release):
#   omatalous-VERSION-windows-x64.tar.gz         what an install updates from
#   omatalous-VERSION-windows-x64-setup.exe      the installer
# Each is signed as a file with cosign (keyless, the run's own identity), and the Sigstore bundle is written beside it
# as <file>.sigstore.json. Then each signature is checked twice: with cosign, as the release notes tell a person to, and
# with the helper that is inside the archive, which is the check a Windows install runs before it takes an update. The
# helper must also refuse the same file with one byte added. Anything else in DIR, or a check that fails, ends with 1,
# and the job has made no release.
# Needs cosign, node 24, tar, and the id-token of the run. COMMIT is the commit the run is on.
set -euo pipefail
dir=$1 version=$2 commit=$3
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
fail() { echo "windows-sign: $*" >&2; exit 1; }

# the signer every release must have: the pattern and the issuer installs check
# shellcheck source=scripts/lib/release.sh
. "$root/scripts/lib/release.sh"

archive=$dir/omatalous-$version-windows-x64.tar.gz
setup=$dir/omatalous-$version-windows-x64-setup.exe
for f in "$archive" "$setup"; do [[ -s $f ]] || fail "no $f"; done
[[ $(find "$dir" -type f | wc -l) == 2 ]] || fail "$dir holds other files than the archive and the installer: $(find "$dir" -type f -printf '%f ')"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# the helper as the archive ships it
tar -xzf "$archive" -C "$work" ./dist/win-helper.js ./manifest.json
[[ $(jq -r .commit "$work/manifest.json") == "$commit" ]] || fail "the archive is of commit $(jq -r .commit "$work/manifest.json"), not $commit"
[[ $(jq -r .version "$work/manifest.json") == "$version" ]] || fail "the archive is of version $(jq -r .version "$work/manifest.json"), not $version"

for f in "$archive" "$setup"; do
  cosign sign-blob --yes --bundle "$f.sigstore.json" "$f" >/dev/null
  [[ -s $f.sigstore.json ]] || fail "cosign wrote no bundle for $f"
  cosign verify-blob --bundle "$f.sigstore.json" --certificate-identity-regexp "$SIGN_IDENTITY_REGEXP" --certificate-oidc-issuer "$SIGN_ISSUER" \
    --certificate-github-workflow-sha "$commit" "$f" >/dev/null 2>&1 || fail "cosign refuses the signature of $f"
  node "$work/dist/win-helper.js" verify "$f" "$f.sigstore.json" "$commit" || fail "the check a Windows install runs refuses the signature of $f"
  # the same check must refuse other bytes under this signature
  cp "$f" "$work/changed"
  printf 'x' >>"$work/changed"
  if node "$work/dist/win-helper.js" verify "$work/changed" "$f.sigstore.json" "$commit" >/dev/null 2>&1; then fail "the check a Windows install runs accepts a changed $f"; fi
  echo "Signed $(basename "$f"), SHA-256 $(sha256sum "$f" | cut -d' ' -f1)" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
done
echo "windows-sign: the archive and the installer of $version are signed, and both checks accept them"
