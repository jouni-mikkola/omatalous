# Releasing

Development and releases happen in the public repository `jouni-mikkola/omatalous`. A release is a pull request that
moves the version, and its merge to `main` starts the release workflow, which can also start from a pushed tag `vX.Y.Z`.
The workflow starts with `plan`, which reads the version and the tag and checks that `version.ts`, the three `package.json`
files and the top `CHANGELOG.md` heading agree. Then two jobs run side by side. `verify` checks that the commit is on
`main`, which only GitHub can say. `build` makes the
amd64 and the arm64 image, each on a runner of its own processor with no emulation, and pushes both to
`ghcr.io/jouni-mikkola/omatalous` by digest with no version tag. `smoke` pulls each by digest on its own runner and starts
it. Every other check (the types, the build, the tests, the upgrade rehearsal) ran on the release pull request
([When CI runs](#when-ci-runs)). Only when `verify`, both builds and both smoke tests
have passed does `publish` give one index of the two the
version tag, sign it with cosign through GitHub OIDC and verify the signature with the function installs run
(`scripts/lib/release.sh`). `release` writes the GitHub release, which is the latest one at once (see Holding and pulling below). A failed check, build
or smoke test leaves no tag, no signature and no release. Between `smoke` and `publish` the job `windows` builds the
Windows installer and runs it ([The Windows files](#the-windows-files)); a red Windows leg stops the release like any other. The return page
workflow publishes `relay/` to GitHub Pages on the same tags and on every push to `main` that changes `relay/`. The
release workflow has no approval step. It runs when a push to `main` brings a version that has no tag yet, when a tag
is pushed, or by hand with *Run workflow* on `main`. On `main` it creates the tag on that commit itself. A push of a
version that is released already does nothing.

Installs before 0.5.1 accept only a signature from a run started by a push. 0.4.0 and 0.5.0 were released by hand, so
those installs could not update to them. Release from a push (a new version on `main`, or a tag) while installs before
0.5.1 are supported. A run started by hand stops unless its `signed_by_hand` box is ticked, because only 0.5.1 and later
accept its signature. Retry a failed release with *Re-run failed jobs*, which keeps the push. Installs made from the
public repository before 0.4.0 accept only a tag (`refs/tags/v…`), so a release from `main` needs one manual update
there (CHANGELOG 0.5.1).

The release and return page workflows run only in the public repository. The checks that gate a change run on every
pull request and end in the summary jobs `ci-ok` and `full-ok`, so a check has one stable name while its jobs change
([When CI runs](#when-ci-runs)). The release workflow does not repeat them.

The release channel checks the image signature, not commit signatures. An install with `ops/allowed_signers` checks commit
signatures, so sign the release commit before such an install updates.

## Cutting a release

1. Decide the version. `prepare.mjs` refuses a version that is not above the newest `v*` tag and the current version.
2. Start from a clean tree on `main`, up to date with `origin/main`.
3. Write the `changelog.d/*.md` fragments for what changed (format in [changelog.d/README.md](../changelog.d/README.md)),
   with the refactors under `section: Internal`. Five or more fragments also need a `_highlights.md` fragment in the same folder.
4. Run `pnpm build && pnpm docs:shots` to refresh the pictures of the README, read them and commit the changed ones
   (the example household only, [DEVELOPMENT.md](DEVELOPMENT.md)). Run `pnpm release:prepare X.Y.Z --dry-run` and read the output. Then run it without `--dry-run` and read the diff:
   `CHANGELOG.md`, `apps/server/src/version.ts` and the three `package.json` files.
5. A release with new migrations also needs `contracts/X.Y.Z/` and the frozen database
   `apps/server/test/fixtures/db/X.Y.Z.sql`. `prepare.mjs` writes both where they are missing. It stops and writes nothing
   where a person must decide: the helper files changed since the last release, or a new table that needs seed rows
   first (`tools/release/fixture.mjs` says where). Make that change, then run step 4 again.
6. Commit as `Release X.Y.Z` and open a pull request. The author is the GitHub no-reply address. Every pull request runs
   `check` and `full`. The release pull request needs a green `full-ok` (with `privacy` and `ci-ok`): all of `pnpm check`,
   the build, the browser tests, and the proof with the smoke test and the upgrade rehearsal. Nothing runs on the
   maintainer's machine as a gate.
7. Squash-merge it as `Release X.Y.Z (#N)`. The release workflow creates the tag on `main` itself and runs plan, verify,
   build, smoke, publish and release.
8. Watch the run. A fault of the runner is *Re-run failed jobs*. A fault in the code is a new commit.
9. After the run, check that the GitHub release is marked latest. On an install, run `./scripts/update.sh --check`,
    press *Päivitä* and confirm the version in *Asetukset > Turvallisuus*. If the release is bad, hold it with
    `gh release edit vX.Y.Z --draft` (see Holding and pulling below).
10. Delete the work branch.

## The smoke test and the rehearsal

The upgrade rehearsals (full.yml, `tools/ci/local-proof.sh` with `tools/ci/upgrade-baselines.txt`) update an install
of each public release to the commit under proof. An update that takes longer than this fails the rehearsal
(`tools/ci/upgrade-run.sh`):

Update budget: 600 s

On each processor the smoke test (`tools/ci/smoke-image.sh IMAGE VERSION COMMIT`) proves that the image's labels match
the version and the commit, that a new install answers `/api/health` within 120 seconds and prints its version, and that
a database of 0.5.0 is accepted by `migrate-check`, starts, keeps its users and ends with every migration applied. The
release machine runs the same script on every image it builds (`tools/ci/local-proof.sh`). By hand, on a machine with Docker: `docker build -t x .`, then
`tools/ci/smoke-image.sh x unknown unknown`.

A red run leaves untagged image digests in `ghcr.io/jouni-mikkola/omatalous` and nothing an install can see: no tag on an
image, no signature, no GitHub release. `publish` and `release` need `verify`, both builds, both smoke tests and the
Windows leg, and the build, which runs beside `verify`, pushes by digest only. A fault of the runner or the network is repeated with
*Re-run failed jobs*, which keeps the push and the jobs that passed; a fault in the code is fixed in a new commit.

The images of a release can be built and smoke tested ahead, by a run of the release workflow on a branch
`candidate/X.Y.Z-...` that holds the exact commit `main` later moves to. That run signs nothing and gives the images no
tag. Until the promotion half lands, the run on `main` builds its own.

The rehearsal is Actions, Release, *Run workflow* on `main` with `dry_run` ticked. The jobs `plan`, `verify`
and `dry-run` run, the last on both runners beside `verify`: the images are built into each runner's own Docker
and smoke tested there, and nothing is pushed, signed or released. `windows-dry-run` then builds the Windows installer
from the files of the amd64 image and runs it. `build`, `smoke`, `windows`, `publish` and `release` are skipped.
Use it after a change to the Dockerfile, the release workflow or the runner images, and before the first release with this
workflow. It does not rehearse the push by digest of `build`, the pull by digest of `smoke`, or `publish` (the index, the
platform check, the signatures of the image and of the Windows files, the label check). Their first run is the release itself. A fault there leaves no tag,
because the tag is made in `publish` after `verify` and both smoke tests, but it costs a release attempt.

Every job of a release runs on `ubuntu-24.04` or `ubuntu-24.04-arm`, and its Windows leg on `windows-2025` like the Windows checks of `full.yml`. A repo rule refuses a `-latest` label. Moving to a newer image
is `RUNNERS` in `tools/repo-rules/runners.ts` and the `runs-on` lines together, then a rehearsal.

## The Windows files

A release carries four files for Windows, beside the image:

- `omatalous-X.Y.Z-windows-x64-setup.exe`, the installer a person runs.
- `omatalous-X.Y.Z-windows-x64.tar.gz`, the same program files as one archive, which an install updates from.
- `<file>.sigstore.json` for each: its signature as a Sigstore bundle.

No JavaScript is built for them. On the amd64 runner, after the smoke test has passed, `tools/ci/windows-payload.sh`
copies `/app` out of the tested image, adds `node.exe`, the service wrapper WinSW and nothing else
(`tools/windows/payload.mjs`; both are fetched by the address and SHA-256 in `tools/windows/pins.json`) and packs the
archive. The job `windows` unpacks it on `windows-2025`, builds the installer with Inno Setup (pinned the same way) and
runs it: a silent install, the front page, the shortcuts, the setup link that makes the first user, an uninstall that
keeps the data, an install over it with the home network let in, and an uninstall with `/PURGE`
(`tools/ci/windows-release.ps1`, `tools/ci/windows-installer.ps1`). What passed goes on as an artifact of the run.

`publish` signs the two files with `cosign sign-blob` under the same identity as the image, and checks each signature
with cosign and with `win-helper verify` taken from the archive itself, which is the check a Windows install runs
before an update. That check must also refuse the file with one byte added (`tools/ci/windows-sign.sh`). `release`
attaches exactly the four files. On a candidate branch `windows` runs too, and `index` waits for it, so a candidate
whose installer fails leaves no `candidate.json`.

The installer is not code signed, so Windows shows its SmartScreen warning for it. The Sigstore bundle says who built
the file; it does not change what Windows shows.

A new Node.js for Windows is `node` in `pins.json` (the version the image and the workflows run, the address of `win-x64/node.exe` and its
SHA-256 from `SHASUMS256.txt` of that version). WinSW and Inno Setup move the same way: version, address, SHA-256 of
the downloaded file. The Windows job of `full.yml` runs on every change to `tools/windows/`.

## Passwords and rollback

From the version of migration `0027_password_argon2id.sql`, a new or changed password is stored as Argon2id and an old
PBKDF2 hash is rewritten at the next good sign-in. A version before it reads only PBKDF2, so a database that holds an
Argon2id hash would lock its members out after a rollback. The rule that prevents it is the migration: it changes no
table and carries no compat floor on purpose, so the older version refuses the database, and `scripts/update.sh --rollback`
puts back the copy from before the update instead of keeping the live database. The cost is that what happened after the
update (rows synced, a changed password) is gone, the same as for any release with a migration the old version cannot
read (0020 is the other). Never give that migration a compat floor, and never move the first Argon2id write to a version
without such a migration. A later version that drops the PBKDF2 branch of `verifyPassword` must first be sure that every
install has signed in once since this one, or the members who have not need a new password (`reset-password`).

While any user still has a PBKDF2 hash, every sign-in spends one PBKDF2 and one Argon2id derivation whoever the name
belongs to (`verifyUniform`), so the time of a check does not tell a known name from an unknown one. The extra derivation
ends when the last old hash has been rewritten.

## Holding and pulling

A release is the latest one the moment it is published, and installs are offered it at their next check or when
*Päivitä* is pressed, never by itself. There is no pre-release step and no promotion.

- Hold a release, so that nobody gets it: `gh release edit vX.Y.Z --draft -R jouni-mikkola/omatalous`. GitHub lists a
  draft to no unauthenticated caller, so installs do not see it.
- Pull a release: `gh release delete vX.Y.Z --yes -R jouni-mikkola/omatalous`. The git tag stays, so the next release
  needs a new version.

A hold or a pull does not remove the tag. An install older than 0.9.0 that is updated by hand with `update.sh` takes
the newest git tag, so ship the fix at once when a release is bad. Their hourly check and the *Päivitä* button read
`/releases/latest` and are safe.

## When CI runs

Three workflows check a change. `ci.yml` and `full.yml` run on every pull request, one that changes documents alone
too, and on every push to `main` that touches more than documents (`**.md`, `docs/`, `relay/`, `LICENSE`). `privacy.yml`
runs on every pull request and every push to `main`. A push to any other branch starts none: the pull request of that
branch checks the same commit. A newer push cancels the older run.

| Workflow | Summary check | What it runs |
|---|---|---|
| `ci.yml` (the light tier, named `check`) | `ci-ok` | the shell lint, the types and the tests of what the change reaches (`tools/check.sh --changed`), in a few minutes |
| `full.yml` (the heavy tier) | `full-ok` | the whole of `pnpm check` in six legs, `pnpm build` with the bundle budgets, the browser tests (`pnpm e2e`) in six legs, and the proof |
| `privacy.yml` | `privacy` | the privacy scan of what the pull request adds, and its title, body and branch name |

The proof (`tools/ci/local-proof.sh`) is the image, its smoke test, the container checks, the signature of the newest
release, the upgrade rehearsal from the releases in `tools/ci/upgrade-baselines.txt` and the drills. On a pull request
it runs only when the change reaches what it exercises (the image and its inputs, the scripts, the migrations, the entry
points, the database layer, its own tools, `full.yml` and this file). On `main` and by hand it always runs. A proof that
was left out counts as passed.

`main` requires `privacy`, `ci-ok` and `full-ok` to merge. `ci-ok` and `full-ok` each fail when a job of their
workflow failed, was cancelled or did not run. No required check runs on a developer's machine. A run started by hand
(`gh workflow run ci.yml` or `full.yml`) checks the branch it names.

The release pull request is checked like any other, and its green `full-ok` is the release gate: all of `pnpm check`,
the build, the browser tests and the proof. The version files it changes are inputs of the proof, so the proof runs on it.
The release workflow does not repeat those checks. It builds the images, smoke tests them, signs them and writes the
release.

## One-time GitHub setup (owner)

This applies to the public repository. The private one only needs CI and the upgrade rehearsal.

- [ ] Two-factor authentication with a hardware key, recovery codes stored offline, no SMS. Review authorised apps and
  personal tokens. This account is the root of trust for every install.
- [ ] Publish the first snapshot. It creates `main`, the default branch, and the
  release workflow only accepts a tag on a commit that is on `main`.
- [ ] Optional hardening, for when someone else gets write access: a ruleset for `main` that blocks force pushes and
  deletion and requires linear history. Only the owner pushes, from the script, so no pull request is required there.
- [ ] Optional hardening: a ruleset for tags `v*` where only the owner creates them, with no updates and no deletion.
- [ ] Secret scanning with push protection and Dependabot alerts. Leave Dependabot security updates off there and fix
  alerts in the private repository, where version and security updates run.
- [ ] Private vulnerability reporting, which the root [SECURITY.md](../SECURITY.md) points to.
- [ ] Actions: only GitHub's and the named actions, approval for workflows from outside collaborators, read-only token by
  default. Allow Actions to write packages.
- [ ] Optional hardening: required reviewer on the `release` environment. GitHub creates the environment on the first run.
- [x] Settings > Pages: serve the `gh-pages` branch, for the return page. Done.
- [ ] After the first push, make the `ghcr.io` package public and link it to the repository.
- [x] Licence: AGPL-3.0-only with the attribution term of section 7(b) from 0.68.0, in `LICENSE` (0.66.0 is under the
  Omatalous Personal Use License 1.0, earlier releases are MIT).
