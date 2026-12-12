# Add-on modules

An install can run one add-on module (lisäosa) that is built and released outside this repository. The public app
knows nothing of what a module does. It holds the generic hooks a module plugs into, a loader that fetches a signed
bundle by request or with an access code, and the trust root that decides which bundles may run.

## First use

1. As an admin, open *Asetukset > Palvelin ja ylläpito* and expand *Lisäosa*. Until you request access or enter a
   code the app makes no request for a module.
2. Press *Pyydä lisäosaa* and send the displayed request to the supplier. If you already have a code, enter it
   instead. Keep the code private.
3. After approval, press *Tarkista päivitys* or wait for the daily check. A downloaded version starts on the next
   server restart. If the card says the request is still waiting, check with the supplier before replacing it.
4. Once the module is running, its card moves to *Asetukset > Lisäosa*. Check the running version there. A member
   sees the tab only if the module offers a card to members.
5. If the version stays the same, check *Asetukset > Turvallisuus* for *Lisäosa hylätty*. A refused update can
   leave the old version running. After a network failure, try *Tarkista päivitys* again when the connection is back.

## The code

The owner pastes one line into "Syötä lisäosan koodi":

```
omt1.<base64url of {"repo":"<owner>/<name>","token":"<read-only token>"}>
```

- `repo`: a GitHub repository, `^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$`.
- `token`: a token that can read that repository's releases, `^[A-Za-z0-9_]{20,255}$`.
- No other key. The whole code is at most 1024 characters. Anything else is refused with one sentence and nothing is
  stored.

The code carries its repository. The one repository the public tree names is `PUBLIC_RELEASES` (`modules/release-repo.ts`), for access by request below. The server keeps the code sealed with the app secret
(settings key `instance_module`, AAD `instance:module`, re-sealed by the secret rotation like the other instance keys).
It is never returned by any route, written to a log, a security event, an error or the household's export. Only the
admin can set or remove it.

## Access by request

An install with no code can ask for the module. Asetukset > Palvelin ja ylläpito > Lisäosa has a button, Pyydä lisäosaa (`POST /api/modules/request`,
admin, once). The install makes an X25519 key pair, keeps the private half sealed with the app secret (settings key
`instance_module_request`, AAD `instance:module-request`, re-sealed by the secret rotation) and shows the request
`omr1.<base64url of {"key": <public key>, "label"?: <household name>}>`, which holds no secret. The admin sends it to the
supplier, who lists the key. A saved code replaces the request; Poista lisäosa removes either.

The releases are read from the public repository `PUBLIC_RELEASES`, with no token. A release carries
`module-<version>.tar.gz.enc`, `module-<version>.tar.gz.sig` and `module-<version>.keys.json`:

- `.enc`: nonce (12) | AES-256-GCM of the tar under a random key of that version | tag (16); the version is the AAD
  `omatalous-module:<version>`.
- `.sig`: the signature of the plain tar, as in the next section.
- `keys.json`: `{"grants": {"<household id>": "<wrapped key>"}}`. The id is 16 hex digits of the SHA-256 of the public key.
  A wrapped key is the version key sealed to the household's key (X25519, HKDF-SHA256, AES-256-GCM, `modules/grant.ts`).

The check finds its id in `keys.json`, unwraps, decrypts and then verifies the tar like any other bundle. Encryption
decides who may read; the signature still decides what may run. With no entry the state is `requested` and no bundle
is downloaded. A household taken off the list keeps the version it has and gets no later one.

## The bundle

A release of the module repository carries two assets:

- `module-<version>.tar.gz`
- `module-<version>.tar.gz.sig`

`<version>` is `MAJOR.MINOR.PATCH`. Drafts and prereleases are ignored.

The tar (ustar, gzip) holds exactly these paths, all relative:

| Path | Required | What |
|---|---|---|
| `manifest.json` | yes | below |
| `server.mjs` | yes | the server half, an ES module |
| `web.mjs` | yes | the web half, an ES module |
| `web.css` | no | its styles |
| `migrations/NNNN_name.sql` | no | its migrations, `9001` to `9899`, each with a compat floor at or below the running version |
| `assets/<file>` | no | further web files (`.mjs`, `.css`, `.svg`, `.png`, `.woff2`), one level |

Directory entries for `migrations/` and `assets/` are allowed. Every other entry is refused: a symlink, a hard link, a
device, a pax or GNU header, an absolute path, a `.` or `..` segment, a backslash, a name outside the table, a second
entry of the same name. Limits: 200 entries, 10 MB a file, 50 MB in all, 25 MB compressed.

### manifest.json

```json
{
  "id": "example",
  "version": "1.4.0",
  "host": ">=0.9.0 <0.11.0",
  "server": "server.mjs",
  "web": "web.mjs",
  "css": "web.css",
  "migrations": "migrations/"
}
```

- `id`: `^[a-z][a-z0-9-]{1,30}$`. Its route prefix (`/api/<id>`), its page id (`#/<id>`) and its folder. Never renamed.
  An id the app uses itself (a first segment of a shared `/api` route, a shared page or CLI command, `RESERVED_IDS` in
  `modules/bundle.ts`) is refused, as it would shadow the shared one.
- `version`: equal to the `<version>` of the asset name.
- `host`: the versions of this app it was built against. Comparators `>=`, `>`, `<=`, `<`, `=`, `^`, `~` or a bare
  version, separated by spaces (all must hold), alternatives joined by `||`. The running version is compared without
  its prerelease part.
- `server`, `web`: exactly `server.mjs` and `web.mjs`. `css`: `web.css` or left out. `migrations`: `migrations/` or
  left out.
- No other key.

### Signature

```sh
ssh-keygen -Y sign -f <release key> -n omatalous-module module-1.4.0.tar.gz
```

The host checks the signature over the tar itself (`apps/server/src/modules/sshsig.ts`), on Linux and on Windows alike,
and accepts what `ssh-keygen -Y verify -f <signers> -I omatalous-module -n omatalous-module -s <sig>` accepts for an
Ed25519 key and a signers line in the form below. Any other kind of key, a certificate, and a signers line with a
wildcard or another option trust nothing. The signers file is `release/module_signers` in this repository, copied into the image as `/app/module_signers`. A line
there reads

```
omatalous-module namespaces="omatalous-module" ssh-ed25519 AAAA...
```

with no comment after the key. The file ships with no key: an install then refuses every bundle. The trust root is
never in the code, the bundle, the environment or the database.

## What the host does

1. **Check.** It runs on `PUT /api/modules/code`, after each start on a new app version, once a day, at a start whose
   last check is over an hour old, and when an admin presses Tarkista päivitys. The host lists the releases of the
   code's repository through `https://api.github.com/repos/<repo>/releases` with the token and takes the five newest
   versions that carry both assets. For each, newest first, it:
   - downloads both assets (HTTPS only; the token goes only to `api.github.com`; a redirect is followed only to an
     `https` address and without the token);
   - verifies the signature and reads the manifest;
   - checks the version, the host range and every tar entry.

   The first release that passes is installed. A bundle that fails any step is refused, and none of it is written
   outside a temporary folder or run. A release older than the installed module is skipped, unless the installed one
   waits for another app version. An old signature stays valid, so a release list without the newer ones must not
   bring an old bundle back. The highest version installed of each id is kept in the database (settings key
   `module_floor`), and a release below it is refused. Removing the code keeps that floor, so a new code does not
   bring an old bundle back either.

   The start checks first, before it loads (`checkModuleBeforeStart`, called from `entry/node.ts` in server mode only):
   with a code and a last check (the `at` of the status) older than an hour, a release found is installed in time
   for the same start to load it, so a restart picks up a new release. It reads the code and the status from the
   database file without writing, keeps its outcome in memory, and the check after the start (`recheckModule`) writes it
   down: the status, the floor and the security events, and counts it as the last check. All its requests share one
   deadline of 20 seconds, and every failure ends in the log, so a slow or failing release service never holds or stops
   the start. A module that is installed stays when the check fails.

   Tarkista päivitys (Asetukset > Lisäosa, admin only, `POST /api/modules/check`) runs the same check at once. It needs
   no password, as it only fetches a signed release, and is limited to one every half minute (429 with `Retry-After`). The
   answer is `{ view, checked }`: `checked` is the version the check installed and whether a restart is needed for
   this process to run it (`restart`), or `null` when it installed none. The card says plainly when a restart is needed.
   The daily check on the hourly tick stays.
2. **Install**: the verified tar and its signature go to `<DATA_DIR>/modules/<id>/<version>/`, and
   `<DATA_DIR>/modules/active.json` names `{ "id", "version" }`. No other version is deleted then: the running
   process keeps serving the web files of the version it started with. The app
   restarts through the maintenance helper when one is linked; otherwise the status says that the module starts at the
   next restart.
3. **Start**: before the database opens, the host reads `active.json`, verifies the kept tar's signature again, checks
   the manifest's host range against the running version, extracts the tar afresh into
   `<DATA_DIR>/modules/<id>/<version>/files/`, imports `server.mjs` and calls its `register(host)`. Then the database
   opens with the module's migrations beside the shared ones. When `active.json` names a module, every other version
   and module in `<DATA_DIR>/modules/` is deleted at this start, when nothing serves it. When `active.json` is missing
   (after a removal), everything in the folder is deleted. A file that is there but not one this code wrote means no
   module, and nothing beside it is deleted. Any failure leaves the module out: the app starts without
   it and the status says why in one line. A migration of the module that fails (`openWithModule` in
   `modules/load.ts`) leaves it out too: the database opens again without the module's files, the security log gets a
   `module_refused` event and the next start tries the module again. A failing shared migration stops the start as before.
4. **Remove** (`DELETE /api/modules/code`): deletes the sealed code and `<DATA_DIR>/modules/active.json`. The module's
   tables and its version floor stay.
   Its migrations are additive with a compat floor (`-- migrate: compat X.Y.Z`), so the app opens that database
   without them. The running process keeps the module, and its web files in `<DATA_DIR>/modules/`, until the next
   restart. That start loads no module and deletes the files.

The status the admin sees (`GET /api/modules`, admin only):

| `state` | Line in Asetukset |
|---|---|
| `none` | Ei yhdistetty. |
| `connected` | Yhdistetty, versio X. |
| `connected`, `noCode` | Käytössä, versio X. Koodia ei ole tallennettu, joten uusia versioita ei haeta. |
| `pending` | Asennettu, käytössä uudelleenkäynnistyksen jälkeen. |
| `waiting` | Odottaa tähän versioon sopivaa lisäosaa. |
| `requested` | Pyyntö on tehty ja odottaa hyväksyntää. (`request` is the text to send.) |
| `refused` | Hylätty: (one reason, never the code). |

The start reads `active.json` before the database opens, so a module whose files were put in place by hand, or whose
code the database lost (one restored from before the code), runs with no code. Its line then names the running version
and says that no check looks for a newer one until the code is entered.

Security events: `module_code_set`, `module_code_removed`, `module_requested`, `module_installed`, `module_refused`.

## Server half

`server.mjs` has a default export `register(host)`. The host object is also on
`globalThis[Symbol.for("omatalous.host")]` while `server.mjs` is evaluated, so the bundle's shims can read the shared
modules at import time.

```ts
interface ModuleHost {
  apiVersion: 1;
  /** The running app version. */
  version: string;
  /** The module's extracted folder. */
  dir: string;
  /** Adds its entry to EXTENSIONS. Called once; the id must equal the manifest's. */
  addExtension(entry: ServerExtension): void;
  /** Shared modules, by import specifier. */
  modules: Readonly<Record<string, unknown>>;
}
```

`ServerExtension` is the type in the server's extension file: `id`, `label`, `routes(s)` (mounted at `/api/<id>` behind the
signed-in user), `tokenReads?`, `deviceTokens?`, `notices?`, `reviewQuestions?`, `stores?`, `leftOut?`, `sealed?`, `securityEvents?`, `demo?`,
`removeDemo?`, `cli?`, `cliUsage?`, `hourly?`, `rowFields?`, `rowParts?`. The host sets `migrationsDir` from the manifest;
an entry's own value is ignored. A registered extension is on: the code is the switch, and there is no flag of its own to
turn off.

`deviceTokens` (`{ prefix, resolve(s, token), revokeAll?(s, userId) }`) lets a device the module paired, such as a browser add-on working in the
background, call the module without a session. A request with `Authorization: Bearer <prefix>…` is answered by that
token alone, and a cookie beside it is not read. The host asks `resolve` for the user (`{ userId }`, or null), and then:

- a token `resolve` does not open, or one whose user is gone or must change a password, is 401 and counts toward the
  limit of wrong service tokens from the address (20 in 15 minutes, then 429 for both kinds);
- the request reaches `/api/<id>/device/` and the paths below it, by any method, as that user with a member's role;
  every other path, the module's own other routes and another module's device routes included, is 403;
- it still needs `X-Requested-With: fetch`, and its `Origin` is not compared with the app's address: no cookie is read,
  so a forged request has nothing to borrow. Every other request keeps the full CSRF check.

The prefix is 2 to 8 lowercase letters and an underscore and never `omt_`; `addExtension` refuses any other. The module
makes, stores (hashed), ends and removes its tokens and writes their security events itself.

`notices(s, user)` gives the module's notices of now for the user. They join the end of the list of
`GET /api/security/notices`, with `<id>:` in front of each id. A notice with no `seen` is a state and lasts while the
module returns it. A state may carry an `href` (an address of the app, `#/` and a route) where it is mended, shown as its link on Asetukset > Turvallisuus, and `action`, which makes it count for the dot on the user menu until the module stops returning it. A failure is logged with the module's id and adds none.

`reviewQuestions(s, user)` gives the module's questions of now for the user. They join the queue of Tarkistettavat
(`GET /api/review`) after the app's own, with `<id>:` in front of each id, and go when the module stops returning them.
A question has a `type`, a `title`, the `question`, an optional `detail`, `date` and `guess` (the id of a choice), `cents`
(the money at stake over a year, 0 for none) and its `choices`. A choice is either an answer the page sends to a route
of the module itself (`answer: { method, path, body }`: `PUT` or `POST`, a path under `/api/<id>/` of letters, digits and
`_.~:-` with no query, `..` or empty part, and a body of at most 4000 characters of JSON) or a link to a page of the app
(`href`, such as `#/review?item=x`, never an address outside the app); any other choice is dropped, and a question left
with no choice goes with it. The question's `id` is letters, digits and `_.:-`, at most 100. Tarkistettavat is the one page that asks, so a module asks there and nowhere else. A failure is logged
with the module's id and adds none.

`host.modules` holds, by specifier:

- `hono`, `@banking/core`
- the server's own files, by their path under `apps/server/src` without `.ts`: `cli-args`, `demo-data`,
  `platform/errors`, `platform/inflight`, `platform/outbound`, `platform/validate`, `routes/shared`,
  `security/encoding`, `security/rate-limit`, `services/analysis`, `services/data-import-stores`, `services/security`

Type-only imports (`db/rows`, `db/types`, `services/context`, `db/data-export-stores`, `services/users`,
`extensions`) need nothing at run time. The bundle carries no copy of these modules: its build maps each import that
resolves to one of them to the host's object (an esbuild plugin that emits
`module.exports = globalThis[Symbol.for("omatalous.host")].modules["<specifier>"]`). Node built-ins stay imports. A new
shared module the module needs is added to this list here first.

## Web half

`web.mjs` has a default export `register(host)`. Before it is imported, the host sets `globalThis.__omatalous`:

```ts
interface WebModuleHost {
  apiVersion: 1;
  /** Adds its entry to WEB_EXTENSIONS. */
  addExtension(entry: WebExtension): void;
  modules: Readonly<Record<string, unknown>>;
}
```

`WebExtension` is the type in the web app's extension file: `id`, `settingsCard?`, `settingsAnchor?`, `page?` (`label`,
`component`), `securityLabels?`, `rowPart?`, `rowMark?`, `yearCards?`.

`host.modules` holds `react`, `react/jsx-runtime`, `react-dom`, `@banking/core`, and the web's own files by their path
under `apps/web/src` without the extension: `api`, `hooks`, `format`, `routes`, `types`, `css`, `design/tokens`,
`charts/Axes`, `charts/CalendarHeat`, `charts/draw`, `charts/kit/Readout`,
`charts/kit/marks`, `charts/scale`, `components/ErrorCard`, `components/Figure`,
`components/Loading`, `components/More`, `components/Section`, `components/Why` (`approxText`, `BasisDoor`, `Estimate`), `components/table/Cells`,
`components/table/KeyValue`, `components/table/Table`, `components/table/selection`, `components/ui/Button`,
`components/ui/Notice` (`apps/web/src/module-host.ts`). The keys and export names are frozen per `apiVersion` in
`contracts/<version>/module-host.json`: a release may add to them and removes none without a higher `apiVersion`. A shared stylesheet the module needs is copied into its `web.css`;
stylesheets hold no state.

### Where the host draws it

| Point | Fed by | Where |
|---|---|---|
| `page` | the module | its own address `#/<id>`, its tab after the others, in the header and in the phone's tab bar (`Shell.tsx`) |
| `settingsCard` | the module | Asetukset > Lisäosa (`#/settings/addon`), above the add-on's own card; an address of its `settingsAnchor` opens it there |
| `yearCards` | the module | after the cards of the year on Vuosi: `yearCards({ year, from, to, scope })` answers the cards for that year (`id`, `order`, `tone`, `kicker`, `hero`, `line`, `chart`), none when it has nothing to say; the cards sort by `order`, then extension id and card id, and a rejected promise adds none |
| `rowMark` | `rowFields` | on the line of a row of Tapahtumat, beside its tags; it keeps the row one line high |
| `rowPart` | `rowFields` | in the opened row of Tapahtumat, above the payee's months |

`rowMark` and `rowPart` get the row as `/api/transactions` returns it, with the fields `rowFields` added, and draw
nothing (return `null`) for a row they know nothing of (`components/ExtensionRowParts.tsx`). Without a module none of
these points draws an element or makes a request.

### Loading in the browser

When a module is loaded on the server, the page (`index.html`) of a signed-in request carries
`<meta name="omatalous-module" content="/modules/<id>/<version>/">`; the page of a request with no session, the
sign-in page included, and the page of an install with no module are the build's own file, byte for byte, so the sign-in
page names no module. `main.tsx` reads the tag before the first render, sets `globalThis.__omatalous`, imports
`<content>web.mjs` and adds `<content>web.css` as a stylesheet. A failure is logged, the app renders without the
module and the shell shows one notice. The files under `/modules/` are served only to a signed-in user, from the
extracted folder, with the app's own CSP. The answer of a sign-in (`POST /api/auth/login`, `POST /api/auth/factor`)
and the state answer of a signed-in request (`GET /api/auth/state`) carry `addOn: true` while a module is loaded; no
answer to a request with no session has the field. A page that has no module reloads once per browser session when such
an answer arrives (a sign-in on the page, or another tab that signed in after the page was served), and the reloaded
page names the module. If the module is still missing after that reload, the shell shows its one notice and the page
does not reload again.

## Building a module (in its own repository)

1. Bundle the server half with esbuild (`format: "esm"`, `platform: "node"`), the shared imports mapped as above.
2. Bundle the web half the same way for the browser (`jsx: "automatic"`), React and the shared files mapped to
   `globalThis.__omatalous.modules`.
3. Write `manifest.json`, tar with `tar --format=ustar -czf module-<version>.tar.gz <files>` (no symlinks), sign, and
   attach both files to a release.

The tests of this repository build such a bundle in a temporary folder, sign it with a throwaway key and load it
(`apps/server/test/modules.test.ts`).
