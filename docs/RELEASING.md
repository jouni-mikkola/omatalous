# Releasing

Development happens in the private repository. Households get the app from the public repository
`jouni-mikkola/omatalous`, which holds one commit per published snapshot. A publish exports the committed tree of
`HEAD` there and pushes `main`, and can push the tag `vX.Y.Z` with it. The public repository's release
workflow starts with `plan`, which reads the version and the tag and checks that `version.ts`, the three `package.json`
files and the top `CHANGELOG.md` heading agree. Then two jobs run side by side. `verify` checks that the commit is on
`main`, which only GitHub can say. `build` makes the
amd64 and the arm64 image, each on a runner of its own processor with no emulation, and pushes both to
`ghcr.io/jouni-mikkola/omatalous` by digest with no version tag. `smoke` pulls each by digest on its own runner and starts
it. Every other check (the types, the build, the tests, the migrations against every baseline) runs before the push, on the
maintainer's machine, on both trees (the release gate and proof below). Only when `verify`, both builds and both smoke tests
have passed does `publish` give one index of the two the
version tag, sign it with cosign through GitHub OIDC and verify the signature with the function installs run
(`scripts/lib/release.sh`). `release` writes the GitHub release, which is the latest one at once (see Holding and pulling below). A failed check, build
or smoke test leaves no tag, no signature and no release. The return page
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

The release and return page workflows run only in the public repository. The upgrade rehearsal runs only on the release
machine (`tools/ci/local-proof.sh`), because its baselines are private commits and it needs Docker for minutes. The light CI
runs in both repositories and ends in one summary job, `ci-ok`, so a check has one stable name while its jobs change. A snapshot leaves out what only the private repository
uses: its plans, process notes and maintainer tools, the release scripts, the branch workflow, the upgrade
baselines and the Dependabot settings. Dependency updates happen in the private repository. A commit merged in the
public one is not refused: the next snapshot replaces the tree and silently undoes it, unless the commit was replayed in
the private repository first ([CONTRIBUTING.md](../CONTRIBUTING.md)).

Snapshots are signed when git is set to sign commits. The release channel does not need that, it checks the image
signature. An install with `ops/allowed_signers` does, so sign them before such an install updates.

## Cutting a release

1. Decide the version. `prepare.mjs` refuses a version that is not above the newest `v*` tag and the current version.
2. Start from a clean tree on `main` of the private repository, up to date with `origin/main`.
3. Write the `changelog.d/*.md` fragments for what changed (format in [changelog.d/README.md](../changelog.d/README.md)),
   with the refactors under `section: Internal`. Five or more fragments also need `changelog.d/_highlights.md`.
4. Run `pnpm release:prepare X.Y.Z --dry-run` and read the output. Then run it without `--dry-run` and read the diff:
   `CHANGELOG.md`, `apps/server/src/version.ts` and the three `package.json` files.
5. A release with new migrations also needs `contracts/X.Y.Z/` and the frozen database
   `apps/server/test/fixtures/db/X.Y.Z.sql`. `prepare.mjs` writes both where they are missing. It stops and writes nothing
   where a person must decide: the helper files changed since the last release, or a new table that needs seed rows
   first (`tools/release/fixture.mjs` says where). Make that change, then run step 4 again.
6. Run the release gate on the release machine: `pnpm check`, and `tools/ci/local-proof.sh` for the smoke test and the
   upgrade rehearsal from every baseline. The light CI does not replace either.
7. Commit `Release X.Y.Z (#N)` through a pull request. The author is the GitHub no-reply address.
8. Publish the snapshot to the public repository: `main`, and the tag `vX.Y.Z` if wanted. The release workflow creates
   the tag on `main` itself and runs plan, verify, build, smoke, publish and release.
9. Watch the run. A fault of the runner is *Re-run failed jobs*. A fault in the code is a new commit.
10. After the run, check that the GitHub release is marked latest. On an install, run `./scripts/update.sh --check`,
    press *Päivitä* and confirm the version in *Asetukset > Turvallisuus*. If the release is bad, hold it with
    `gh release edit vX.Y.Z --draft` (see Holding and pulling below).
11. Delete the work branch.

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
image, no signature, no GitHub release. `publish` and `release` need `verify`, both builds and both smoke tests, and
the build, which runs beside `verify`, pushes by digest only. A fault of the runner or the network is repeated with
*Re-run failed jobs*, which keeps the push and the jobs that passed; a fault in the code is fixed in a new commit.

The images of a release can be built and smoke tested ahead, by a run of the release workflow on a branch
`candidate/X.Y.Z-...` that holds the exact commit `main` later moves to. That run signs nothing and gives the images no
tag. Until the promotion half lands, the run on `main` builds its own.

The rehearsal is Actions, Release, *Run workflow* on `main` with `dry_run` ticked. The jobs `plan`, `verify`
and `dry-run` run, the last on both runners beside `verify`: the images are built into each runner's own Docker
and smoke tested there, and nothing is pushed, signed or released. `build`, `smoke`, `publish` and `release` are skipped.
Use it after a change to the Dockerfile, the release workflow or the runner images, and before the first release with this
workflow. It does not rehearse the push by digest of `build`, the pull by digest of `smoke`, or `publish` (the index, the
platform check, the signature, the label check). Their first run is the release itself. A fault there leaves no tag,
because the tag is made in `publish` after `verify` and both smoke tests, but it costs a release attempt.

Every job runs on `ubuntu-24.04` or `ubuntu-24.04-arm`, and a repo rule refuses a `-latest` label. Moving to a newer image
is `RUNNERS` in `tools/repo-rules/runners.ts` and the `runs-on` lines together, then a rehearsal.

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

The private repository pays for its Actions minutes (2,000 a month), so only a run started by hand (`workflow_dispatch`)
does any work there: `ci.yml` skips every job, `ci-ok` included, on a push or a pull request in the private repository. The public repository runs CI on
every push and pull request that touches more than documents (`**.md`, `docs/`, `relay/`, `LICENSE`), which is free.

CI on GitHub is the light tier: the shell lint, the types and the tests of what the change reaches (`tools/check.sh
--changed BASE`, with `BASE` from `tools/ci/light-scope.sh`: the base branch of a pull request, the commit a push
replaced, everything for a hand start or a new branch), the pnpm store cached, a newer push cancelling the older run
(every push to `main` runs to the end), no matrix, a limit of ten minutes a job. The heavy checks are not in the file: the whole of `pnpm check` (all tests,
all shell suites, the self-tests of the tools), `pnpm build`, `pnpm e2e`, and the Docker checks run on the release
machine, in the gate and the proof of a release. A run started by hand (`gh workflow run ci.yml`) is the full CI on a
clean runner as before: shell and js run everything and the build, and the jobs `e2e` and `docker` exist for that start
only. No test is deleted, each one runs on the release machine. What a document-only change can
break (a repo rule that reads Markdown, the version in CHANGELOG.md) is caught by `pnpm check` before it lands and by the
release gate.

| Workflow | Private repository | Public repository |
|---|---|---|
| `ci.yml`, the light tier (lint, types and the tests of the change, under five minutes) | `workflow_dispatch` only, and then the same light tier against `main`; a pull request skips every job. No release step starts it | every push and pull request that touches more than documents, and by hand |

A push to the private repository leaves a skipped `ci-ok` on its commit. `tools/ci/wait.sh` (no release step uses it
any more; it reads the check runs of a commit by hand) ignores skipped check runs, so only a run that did the work answers
for a commit. The concurrency group of `ci.yml` names the event, so that skipped run never cancels a dispatched one.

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
