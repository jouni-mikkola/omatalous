# A signed file from outside, for the signature check

`a.txt` and `bundle.sigstore.json.b64` are the `happy-path-v0.3` case of the Sigstore conformance suite
(https://github.com/sigstore/sigstore-conformance, `test/assets/bundle-verify/`, Apache License 2.0): a file signed
keylessly by a GitHub workflow of that project, in the bundle format `cosign sign-blob --bundle` writes.

- Signer: `https://github.com/sigstore-conformance/extremely-dangerous-public-oidc-beacon/.github/workflows/extremely-dangerous-oidc-beacon.yml@refs/heads/main`
- Issuer: `https://token.actions.githubusercontent.com`
- Commit of the run: `c7b3dfb335f051e1c86bda4c716fac97df62ad81`

`trusted_root.json` is Sigstore's public trusted root as published on 2026-12-10
(https://github.com/sigstore/root-signing, `targets/trusted_root.json`). The tests read it from here so that they need
no network. An install fetches the current one through TUF.

`rekor2-bundle.sigstore.json.b64` and `rekor2-trusted_root.json` are the `rekor2-happy-path` case of the same suite:
the same file signed by the same workflow (commit `9739798945b2a848e911bcf1dddb97298cade0b1`), with its entry in a log
of the second generation (Rekor v2: no time in the entry, a timestamp of a timestamp authority beside it). That is the
form a newer cosign writes. Its trusted root is Sigstore's staging root, which the suite ships with the case.

The bundles are kept in base64 (`base64 -w 76 bundle.sigstore.json`), because the log's own line in them holds a character
that repo rule 4 keeps out of every text file. `a.txt` is compared byte for byte: do not reformat it.
