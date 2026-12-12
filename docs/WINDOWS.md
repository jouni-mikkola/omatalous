# Omatalous on Windows

Omatalous runs on a Windows computer as a service: it starts with Windows, needs nobody signed in, and is opened in a
browser. This page is the whole install. Docker, Ubuntu and the scripts of [INSTALL.md](INSTALL.md) are not needed.

You need a 64-bit Windows 10 or 11 and an account that may install programs. The app fetches from the bank only while
the computer is on and awake; after sleep it catches up.

## 1. Install

1. Download `omatalous-X.Y.Z-windows-x64-setup.exe` from the newest
   [release](https://github.com/jouni-mikkola/omatalous/releases/latest) and run it.
2. Windows shows "Windows protected your PC" (SmartScreen), because the installer carries no paid code signing
   certificate. Press *More info*, then *Run anyway*. [Checking the download](#checking-the-download) tells how to see
   for yourself that the file is the one the project built.
3. Windows asks once for permission to change the computer. The installer then asks two things:
   - a shortcut on the desktop;
   - *Let the other devices of the home network open Omatalous*. Leave it off if the app is used on this computer
     only. It can be turned on later by running the installer again.
4. When the installer ends, the browser opens on the page that creates the first user. That link works for 24 hours. If
   it is lost, run the installer again: it opens a new one and keeps everything else.

The install takes under a minute. After it Omatalous is in the Start menu, and its address is `http://localhost:8080`
(the next free port when 8080 is taken; the shortcut always has the right one).

## 2. First data

- *Lataa esimerkkitiedot* fills the pages with a made-up household, to look around. It is removed with one button.
- *Tuo tiliote* reads a file exported from your bank (CSV or camt.053). No registration is needed, and the file does
  not leave the computer.
- *Ota pankkipalvelu käyttöön* connects the bank so that transactions arrive by themselves. It needs a free
  registration at Enable Banking and takes about 15 minutes: [Connecting a bank](ENABLE_BANKING.md).

A sign-in lasts a year from its last use. The bank's consent lasts at most 180 days, by the bank's rules;
*Tarkistettavat* tells 30 days before it ends.

## Other devices at home

With *Let the other devices of the home network open Omatalous* on, a phone or another computer on the same network
opens `http://<name of this computer>:8080`. If the name does not open (many phones cannot find a Windows computer by
its name), use the computer's IP address instead: `http://192.168.x.x:8080`. If the shortcut uses another port, replace 8080 with that port on every device. The installer opens the port in Windows
Firewall for private and domain networks only. The connection is plain http: use it at home, never on a public network.

The app answers by its own address, by `localhost`, by an IP address and by the names on the `ALLOWED_HOSTS` line of
`C:\ProgramData\Omatalous\omatalous.env`. The install writes this computer's name there, with its `.local` and `.lan`
forms. A page opened by any other name gets the error 421. To add a name, open Notepad as administrator, add the name
to that line after a comma, save, and restart the computer. *Asetukset > Palvelin ja ylläpito > Palvelin* lists the
names in use.

To close the app to the network again, set `HOST=127.0.0.1` in the same file, restart the computer, and remove the
rule *Omatalous* in Windows Firewall (*Inbound Rules*). Running the installer with the box unticked does not close it.

## Updates

*Asetukset > Palvelin ja ylläpito* shows when a new version is out; the app looks once an hour. *Päivitä* installs it:
the app checks the signature of the download, copies the database, stops for a few seconds and starts the new version.
If the new version does not answer, the previous one is put back by itself. *Palauta edellinen versio* goes back by
hand.

*Asenna uusi versio yöllä* installs new versions without asking, at 3 at night, when the computer is on. It is off
until an admin turns it on.

Running a newer installer over the install also updates it and keeps the data.

## Your data and copies

| What | Where |
|---|---|
| The database | `C:\ProgramData\Omatalous\data` |
| The key that encrypts the bank credentials | `C:\ProgramData\Omatalous\secrets\app_secret` |
| Settings | `C:\ProgramData\Omatalous\omatalous.env` |
| Logs | `C:\ProgramData\Omatalous\logs` |
| The program | `C:\Program Files\Omatalous` |

Only administrators and the service's own account can read the data and secrets folders.

**The app makes no backups.** It keeps copies of the database from before each update in the data folder, on the same
disk. For a copy that survives the disk, either

- press *Vie kaikki tiedot* under *Asetukset > Vienti ja tuonti* now and then and keep the file somewhere else, or
- copy the `data` and `secrets` folders to another disk while the service is stopped (*Services* > *Omatalous* >
  *Stop*, copy, *Start*). The database without `app_secret` opens, but the bank connections must be made again.

## Uninstall

*Settings > Apps > Installed apps > Omatalous > Uninstall*. The uninstaller asks whether to remove the household's
data too. *No* keeps `C:\ProgramData\Omatalous`, and a later install finds it.

## What runs on the computer

- The service *Omatalous*, under its own account `NT SERVICE\Omatalous` with no rights beyond its folders. Windows
  restarts it if it stops. It uses about 70 MB of memory and no processor time when idle.
- The scheduled task *Omatalous maintenance*, once a minute as SYSTEM. It carries out what an admin asks for on the
  maintenance page (update, restart, logs) and asks GitHub once an hour whether a new version is out.
- Nothing else: no tray program, no telemetry. [Security and privacy](SECURITY.md) lists every outside address.

## The command line

A forgotten password of the only admin, and a few other things, need the app's command line. Open *Windows PowerShell*
as administrator:

```powershell
$v = "$env:ProgramFiles\Omatalous\versions\" + (Get-Content "$env:ProgramData\Omatalous\journal\state.json" -Raw | ConvertFrom-Json).current
$env:DATA_DIR = "$env:ProgramData\Omatalous\data"; $env:APP_SECRET_FILE = "$env:ProgramData\Omatalous\secrets\app_secret"
& "$v\node.exe" "--env-file=$env:ProgramData\Omatalous\omatalous.env" "$v\dist\node.js" user reset-password <username>
```

It prints a temporary password. `help` in place of `user reset-password <username>` lists the commands.

## Checking the download

Each file of a release has a `.sigstore.json` beside it: a signature that says the project's release workflow built
the file. With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/) installed, download both and run

```powershell
cosign verify-blob --bundle omatalous-X.Y.Z-windows-x64-setup.exe.sigstore.json --certificate-oidc-issuer https://token.actions.githubusercontent.com --certificate-identity-regexp '^https://github\.com/jouni-mikkola/omatalous/\.github/workflows/release\.yml@refs/(tags/v[0-9]+\.[0-9]+\.[0-9]+|heads/main)$' omatalous-X.Y.Z-windows-x64-setup.exe
```

`Verified OK` means the file is the released one. An update inside the app makes the same check itself and refuses a
file that fails it.

## Not on Windows

- HTTPS and use from outside the home (the Caddy and VPN setups of [ADVANCED.md](ADVANCED.md)).
- The system check and the helper renewal of the maintenance page.
- A second copy of the app on the same computer.

[Troubleshooting](TROUBLESHOOTING.md#windows) has the Windows problems.
