# Troubleshooting

## Start here

Log in to the machine and go to the Omatalous folder. If a command below says permission denied, log out, log in again
and retry:

```bash
cd ~/omatalous
```

1. Check the install. In the app, open *Asetukset > Palvelin ja ylläpito > Tila* and press *Tarkista järjestelmä*. If the app does not
   open at all, run `./scripts/doctor.sh` on the machine instead. Both name the problem and the command that fixes it.
2. Restart the app with *Käynnistä sovellus uudelleen*, or `docker compose restart banking`.
3. If the trouble began with an update, press *Palauta edellinen versio*, or run `./scripts/update.sh --rollback`. The
   maintenance helper does this by itself when the app has not answered for ten minutes within an hour of an update,
   see [the watchdog](ADVANCED.md#the-watchdog).
4. Read the end of the log with `docker compose logs --tail 100 banking`.

If none of that helps, put back your own copy of the data folder or [start over](ADVANCED.md#start-over).

The tables below list the usual cases. Messages from the scripts are in English, the app's in Finnish.

A Windows install has none of these scripts: its cases are under [Windows](#windows).

## Windows

The install is described in [WINDOWS.md](WINDOWS.md). The logs are in `C:\ProgramData\Omatalous\logs`, and *Lue lokit*
under *Asetukset > Palvelin ja ylläpito* shows their end.

| What you see | What to do |
|---|---|
| "Windows protected your PC" when the installer is started | The installer has no code signing certificate. Press *More info*, then *Run anyway*. [Checking the download](WINDOWS.md#checking-the-download) tells how to check the file first. |
| The browser says the page cannot be reached | Open *Services* (press Start and type it), find *Omatalous* and press *Start*. If it stops again, read `omatalous-service.err.log` in the logs folder. Running the installer again repairs a broken install and keeps the data. |
| The shortcut opens another program's page | Another program took the port while Omatalous was stopped. Stop that program and start the service *Omatalous*. |
| "Väärä asennuskoodi." or "Asennuskoodi on vanhentunut." on the setup page, or the setup link is lost | Run the installer again. It opens a new link, which works for 24 hours. |
| The installer finishes with an error (exit code 20 in a silent install) | If the service did not start, check the latest log under `C:\ProgramData\Omatalous\logs` and that the port in `omatalous.env` is free. If only the setup link failed, run the installer again to get a new link. Reinstalling keeps the data. |
| A phone or another computer does not open the app | Run the installer again and tick *Let the other devices of the home network open Omatalous*. The device must be on the same home network, and Windows must hold that network as *Private* (*Settings > Network & internet*, the network's properties). Try the computer's IP address in place of its name. |
| A page opened by a name shows only an error (421) | The app answers by `localhost`, an IP address, this computer's name and the names of `ALLOWED_HOSTS`. Add the name as [WINDOWS.md](WINDOWS.md#other-devices-at-home) says. |
| The figures are a day or two old | The computer was off or asleep at the fetch times. The app fetches when it is next awake, and *Hae nyt* fetches at once. To keep it fetching, let the computer stay awake on mains power (*Settings > System > Power*). |
| "Uuden version allekirjoitus ei kelpaa. Mikään ei muuttunut." after *Päivitä* | The downloaded file failed its signature check and was not installed. Try again later. If it repeats, report it as [SECURITY.md](../SECURITY.md) says. |
| The page does not come back after *Päivitä* | A version that does not answer is put back by itself within a few minutes. If the page is still away after ten minutes, restart the computer: an update that was cut off is taken back at the start. |
| The notice "Ylläpitoapurista ei ole kuulunut vuorokauteen." | The scheduled task *Omatalous maintenance* is not running. Run the installer again: it makes the task anew. |
| You forgot the password of the only admin | [The command line](WINDOWS.md#the-command-line) prints a temporary password. |
| The disk of the computer broke or Windows was installed anew | The app makes no backups. Install Omatalous, stop the service, put your copy of the `data` and `secrets` folders into `C:\ProgramData\Omatalous`, and start the service. |

## During the install

Pasting the install command from [step 1 of the install guide](INSTALL.md#1-get-omatalous) again after a fix is always
safe, and so is `./scripts/install.sh` in the folder `~/omatalous`. It continues where it stopped. If you gave `--dir` or
`--new-instance` the first time, paste the command with the same option, or it starts another install in `~/omatalous`.

| What you see | What to do |
|---|---|
| `curl: command not found` | Run `sudo apt update && sudo apt install -y curl`, then paste the install command again. |
| `omatalous-install.sh: FAILED` and "computed checksum did NOT match" | The downloaded file differs from the hash in the command, so nothing ran. The page can take ten minutes to update after a release: wait, then paste the command again. If it fails again, do not run the file, and report it as [SECURITY.md](../SECURITY.md) says. |
| "Run this as your normal user, not as root" | Log in as your normal user and paste the command again. The installer asks for `sudo` when it needs it. |
| `git: command not found` or "git is missing" | The script offers to install git. If you said no, run `sudo apt update && sudo apt install -y git`, then paste the install command again. |
| "Omatalous has no release yet", "GitHub did not answer" or "GitHub answered with HTTP ..." | Wait a few minutes and paste the command again. The message also prints the commands that install without the script. |
| "... is not a clone of Omatalous" | The folder (`~/omatalous` unless you gave `--dir`) holds something else, and the script leaves it alone. Add `--dir FOLDER` with a new folder to the end of the command. |
| "... is not on the main branch" | The newest release is not part of the project's main branch, so the script refused it and installed nothing. Do not install it by hand, and report it as [SECURITY.md](../SECURITY.md) says. |
| "Docker is missing" or `docker: command not found` | Run `./scripts/install.sh --install-docker`. It installs Docker and carries on with the install. |
| "Your user has no access to Docker" or `permission denied ... docker.sock` | Close the SSH connection and open it again (or log out and in on the machine itself), then paste the install command again. The installer gave your user the Docker right, and a new login makes it take effect. The installer tries to carry on in a new session by itself first, with `sg` or, where that is missing (Ubuntu 26.04.1), with `sudo`. |
| No QR code under the setup link | Install `qrencode` (`sudo apt install qrencode`) and run `./scripts/install.sh` again. The installer never installs it by itself. |
| "Only ... MB free on the disk" or "The disk filled up during the build" | Free disk space with `docker image prune -f && docker builder prune -f`, then run the installer again. |
| The build stops and the machine has less than 2 GB of memory | Give the machine more memory, then run the installer again. |
| "The build had no network connection" | The machine cannot reach the internet. Check that `curl -I https://registry.npmjs.org` answers, then run the installer again. |
| "Docker Hub limits pulls from this address" | Wait an hour, then run the installer again. |
| "Port 8080 is already in use" | Another program uses the port. Run `./scripts/install.sh --port 8085`. |
| "Another install or update is already running in this folder" (`update.sh` says "Another update or install is already running in this folder.", `reset.sh` "An install or update is running in this folder.") | Another install, update or reset runs in the same folder. The lock is the folder itself, and it holds until that run ends, also after the run has replaced `scripts/install.sh`. `install.sh` (also with `--ops-helper`), `update.sh` and `reset.sh` do not wait for it: they stop at once with these words and change nothing, so run the command again when the other run has ended. The maintenance helper's address change, cleaning of old images and watchdog do nothing while the lock is held. Run the scripts as the user who owns the folder, because a run by another user, for example with `sudo`, is not seen by the lock's look at old holders. |
| "Maintenance helper: off (...)" on the last line | The reason is in the brackets. Fix it, then run `./scripts/install.sh --ops-helper`. If the install ran as root, run it again as your normal user. |
| "Maintenance helper: not working yet, run: sudo systemctl restart user@...service" on the last line | The systemd user manager started before your user joined the docker group, so the timer cannot reach Docker. Run the command it prints, or reboot. Nothing else is needed. |
| "Maintenance helper: on (cron, because the systemd user manager does not have the docker group yet)" | It works, and cron keeps running it after a reboot. To move it to the systemd timer, run `./scripts/install.sh --ops-helper` after a reboot, though nothing needs it. |

## Opening the app

| What you see | What to do |
|---|---|
| The address does not open on a phone | The phone must be on your home Wi-Fi, not on a guest network. A virtual machine needs a bridged network adapter. |
| The address stopped working after the machine or the router restarted | The machine got a new address. With the maintenance helper on, the app moves to the new address by itself after ten minutes, and `ops/helper.log` has the line "Osoite vaihtui: http://...". [ADVANCED.md](ADVANCED.md#the-address) says when it does not follow. Then run `./scripts/install.sh --bind <new address>`, using the address `hostname -I` prints. The installer saves it in the app too. Then reserve it in the router as [INSTALL.md](INSTALL.md#after-the-install) says. |
| You lost the setup link before creating the first user | Run `./scripts/install.sh` again. It prints a new link. |
| "Väärä asennuskoodi." or "Asennuskoodi on vanhentunut." on the setup page | A generated setup code works for 24 hours. Run `./scripts/install.sh` in the install folder (for a second copy, its own folder). It prints a new link. A `SETUP_CODE` kept in `.env` never expires and is typed as written there. The script prints no link for it unless it has the generated shape. |
| You forgot your password | Another admin can press *Nollaa salasana* under *Asetukset > Jäsenet*. If you are the only admin, run `docker compose exec banking node dist/node.js user reset-password <username>`. It prints a temporary password. |
| Login does not stay on an https address | Use the address shown under *Asetukset > Palvelin ja ylläpito > Palvelin*. |

## Connecting the bank

| What you see | What to do |
|---|---|
| The browser stays on the `github.io` page or shows an error after the bank login | Use a device on your home Wi-Fi and try again. If it still fails, copy the whole address from the browser's address bar and paste it under *Asetukset > Pankit ja tilit > Pankkiyhteydet*, in the field under *Jos yhdistäminen jäi kesken*. Then press *Viimeistele*. |
| A message that names Enable Banking, or an account or a card that is missing | The messages and what they mean are in [Errors](ENABLE_BANKING.md#errors). |
| "Liian monta testiä peräkkäin. Odota muutama minuutti." | A test of an Enable Banking key or Application ID sends a request to Enable Banking, so a member can run eight in ten minutes and the admin's checks share eight for the whole copy. Wait and try again. |
| You look for the import of Nordea CSV files | It was removed in 0.9.0. Transactions come only through a bank connection, see [INSTALL.md](INSTALL.md#4-connect-a-bank). An account that an older version made from CSV files stays with its rows, and when you connect the same account through the bank, the rows move into the bank's account. |
| A bank is missing from the list of *Yhdistä pankki* | The list shows the banks your Enable Banking app offers. Check the app under *Asetukset > Pankit ja tilit > Pankkisovellus*, see [Which banks](ENABLE_BANKING.md#which-banks). |

## Updates

| What you see | What to do |
|---|---|
| The app keeps restarting and the log says "The database was upgraded by a newer app version" | The database is from a newer version than the app. Run `./scripts/update.sh`. |
| The browser update says "Uuden version asetukset eivät täytä turvasääntöjä (caddy: image caddy:...)". Mitään ei muuttunut. | The maintenance helper of your install takes only `caddy:2` for Caddy, and the new release pins the image to a release and its digest. Nothing was changed. Update once by hand in the install folder: `git fetch origin && git checkout -B main origin/main && ./scripts/update.sh`. That brings the new helper, and the next updates run from the browser again. See [Updates in detail](ADVANCED.md#updates-in-detail). |
| An update and its rollback both failed | Follow the commands in `ops/RECOVERY.txt`. |
| The helper says "Uusi versio ei jatka asennettua versiota", or `update.sh` lists one new change "Omatalous X.Y.Z" and then says "The update was interrupted" each time, or `./scripts/update.sh --check-crossing` says "this folder is not on it" | The public repository started its history again after 0.66.0. An install on 0.66.0 moves to the new history by itself; one on an older version stays where it is, and nothing was changed. In the install folder run `git fetch origin && git checkout -B main origin/main && ./scripts/update.sh`. `.env`, the data, the copies and the container stay as they are, and the image is checked as in any update. |
| "The database changes of the new version failed on a copy of your data" (in the browser: "Uuden version tietokantamuutokset epäonnistuivat kopiolla") | The update stopped before anything was changed. The old version is still running and your data is as it was. Try again after the next release. If it repeats, report it with the output of `./scripts/doctor.sh`. |
| "The migration check could not run" (in the browser: "Tietokantamuutosten tarkistusta ei voitu ajaa") | The check of the new version's database changes did not start or was killed, for example by a Docker error or too little memory or disk. Nothing was changed and the old version is still running. Free memory or disk space (`df -h`, `docker image prune -f`) and run the update again. |
| "The database copy from before the update ... is missing or damaged" | A rollback checks its copy before it stops anything, so the app is still running. Put back your own copy of the data folder if you need an older one. |
| After a rollback, what was written since the update is gone | The previous version could not read the updated database, so the rollback put back the copy from before the update. That happens when it refused the database, when it is 0.5.x or older, when the check took too long and when Docker failed. A rollback to 0.6.0 or later keeps the data when every newer migration has a compat floor at or below the previous version. The database as it was right before the rollback is saved as `pre-rollback-*.db` in `/data/backups`. To use it, update again with `./scripts/update.sh`, stop the app and put that file in place of `banking.db` in the data volume. |
| *Asetukset > Palvelin ja ylläpito > Tila* says "Ylläpitoapuri ei ole käytössä" or that the helper is out of date | Run `./scripts/install.sh --ops-helper`. |
| "Edellinen versio palautettiin, koska sovellus ei vastannut 10 minuuttiin" | The new version did not answer for ten minutes, so the helper took the update back by itself, once. The app's last 60 log lines from before are in `ops/run/watchdog-<AT>.log` and `ops/helper.log` has lines that start with `watchdog:`. The daily check offers the version again within a day. To keep a broken version up for debugging, see [the watchdog](ADVANCED.md#the-watchdog). If the app is still down, `ops/RECOVERY.txt` has the commands. |
| "Edellinen versio palautettiin, koska uusi ylläpitoapuri ei toiminut" | The update brought a maintenance helper that failed its self-test, so the update was taken back at once. `./scripts/ops-helper.sh --self-test` prints the reason. Try again after the next release, and report it with that output if it repeats. |
| "Päivitetty: ..., mutta uusi ylläpitoapuri ei toimi (...). Päivitystä ei palautettu, koska tuoretta varmuuskopiota ei ole." | The new version runs and its helper does not. There was no copy from the last hour to go back to, so the update stays. Repair the helper on the machine using the reason in the message. `./scripts/update.sh --rollback` still goes back. |
| `ops/helper.log` has "launcher: the helper of this folder cannot be run (...)" | The clone's helper is broken, for example after an update that went wrong. The last good copy runs for it, so the page still works. Press *Päivitä* or *Palauta edellinen versio*, or run `./scripts/update.sh`. `./scripts/doctor.sh` warns too, and `cat ~/.local/share/omatalous/<name>/.note` shows the reason. When the line also says that the last good copy is damaged or cannot be run, nothing runs: run `./scripts/update.sh`, then `./scripts/install.sh --ops-helper`. |
| "Already on vX.Y.Z, newer than the latest release (vY)." | The install runs a version above the latest release, for example one that was held back or pulled, and `update.sh` changed nothing. It offers the next release when that is out. |
| "Could not ask GitHub for the latest release. Nothing was changed." | `update.sh` by hand could not reach `api.github.com`, or GitHub gave an answer that is no list of releases. Try again later, or check `curl -I https://api.github.com`. It also appears when GitHub lists no release while the folder has release tags. |
| "GitHub turned the request down: the limit of requests for this address was met. Nothing was changed. Wait an hour and run this again." | `update.sh` by hand asked which release is out and GitHub answered 403 or 429, which is how it says that one address asked too often (60 requests an hour without a token, so a network where many machines share one address can meet it). The script does not try again. Wait an hour and run `./scripts/update.sh` again. If the same words come back after that, try from another network. |
| "Release vX.Y.Z is not in this folder." | GitHub names a tag that `git fetch --tags` has not brought. Check the network, run `git fetch --tags` and try again. |
| "Nothing was restored and the current version was started again. A run with no terminal restores the copy only with --yes" | `./scripts/update.sh --rollback` ran from a script or cron, and the rollback had to put back the database copy from before the update. With no terminal there is nobody to ask, so it changed nothing. Run it in a terminal and answer, or add `--yes`. |

Before an update, `./scripts/update.sh --check` says the version now, the one an update would install and whether its
database changes apply. A release image is pulled and its signature checked, its migrations are tried on a copy of the
database, and nothing of the install changes. Exit code 3 means the migrations failed on the copy, as in an update. A
source update builds its image first, so `--check` cannot tell its migrations.

## The database, the copies and the disk

| What you see | What to do |
|---|---|
| The page answers only "Tietokanta on vaurioitunut, joten sovellus ei käynnisty" and the log says "database: ... is damaged" | The database failed its check. The app changed nothing and does not start on it. Stop the app, put back your own copy of the data folder (the app makes no backups) and start it again. |
| "Toinen toiminto on kesken." | A reset is still ending bank connections. Wait until it ends and try again. |
| "Tietojen haku on kesken. Yritä hetken päästä uudelleen." | *Tyhjennä kaikki tiedot* waits for a bank fetch to end. Try again in a moment. |
| The notice "Palvelimen levyllä on enää ... Mt vapaata tilaa." | Press *Siivoa levy* under *Asetukset > Palvelin ja ylläpito > Tila* and check `df -h`. Under 128 MB the app deletes its reserve file `/data/.reserve`, and the log says "the data disk is nearly full". |
| The notice "Ylläpitoapurista ei ole kuulunut vuorokauteen." | The helper has not reported for 24 hours. Run `./scripts/ops-helper.sh --self-test` as your normal user, and `./scripts/install.sh --ops-helper` if it fails. |
| "not enough free space for a database copy: ..." in the log, or "Could not copy the database into the data volume ..." from `update.sh` | A copy needs twice the size of the database and its `-wal` file free in the folder it goes to. The old version still runs. Free space on the data volume, see it with `docker compose exec banking df -h /data`. |
| "No copy could be made before migrating, so ... did not run and the database is unchanged" | The server does not start, for the same reason: no room for the copy it takes before a migration. Free space and start the app again. |
| "database copies are not pruned: the live database ... fails its check" | No copy is deleted while the database fails its check, so that the copy you need stays. Put back your own copy of the data folder. |

## Away from home and second copies

| What you see | What to do |
|---|---|
| Your own domain has no certificate | Check that the DNS record points to your public address and that ports 80 and 443 are forwarded to the machine, then read `docker compose logs caddy`. |
| The app was reached through a Cloudflare address and now it is not | Remote access through Cloudflare is gone from the app. Open the app on the home network, or run `./scripts/install.sh --reconfigure` and choose your own domain. The `cloudflared` container, if one is left, can be removed with `docker compose up -d --remove-orphans`. |
| A second copy does not start | Run its own `./scripts/doctor.sh` in its folder, for example `cd ~/isa`. |

## Loans

| What you see | What to do |
|---|---|
| A debt may be counted twice, and *Lainat* says "Sama velka voi olla summassa kahdesti" | A saved loan and a connected card or loan account may be the same debt, and until you say so both are counted. Open the loan under *Varat ja velat > Lainat*, press *Muokkaa*, choose the account in *Sama velka pankin tilillä* and save, or follow the link in the report's sentence. The debt then counts once, with the balance from the bank. |

## Figures and categories

How the figures are counted is in [Money flows](MONEY_FLOWS.md). The rows below are for a figure that looks wrong or a row that sits in the wrong category.

| What you see | What to do |
|---|---|
| A figure of an earlier month is not what it was before the update | The first start after an update sorts every row again with the newer rules. Categories, merchant names and card bills of past months can change, and so does every figure built on them. The bank's rows are as they were, and nothing is lost. A category you chose yourself stays. Your own rules and your marks on subscriptions follow a merchant to its new name. When several merchants get one name, a rule on one of them would reach them all, so it becomes your own category choice on the rows it covered, and a mark on one of them does not carry over to the new name. To see the rows behind a figure, open a category or a merchant name in a report or on a page: it opens *Tapahtumat* on those rows. There you can also search a merchant or a message and choose the account and the dates. |
| A category in *Kategoriat* has a minus at the end | The category got more refunds than spending in the period. The totals still equal the expense in *Tulot ja menot*. |
| A payment to a person is in the wrong place, for example rent shown as *Maksut yksityishenkilöille* | The app tells a payment to a person from the name beside it and the words of the bank, and cannot know what the payment was for. Change the category on the row in *Tapahtumat*. If every payment to that name has the same purpose, leave the line in the opened row as it is (it names how many other rows move; *Vain tämä tapahtuma* turns that off): old rows and later ones follow. If the person gets money for two things, write a rule instead: under *Tapahtumat > Säännöt*, choose *Viesti*, write a word that the message holds (for example vuokra), choose the category and press *Lisää*. A category you chose by hand goes before a rule and stays after an update. The app learns nothing from one fix by itself: it does not read another person, another message or the next payment differently because of it. |
| Money from a relative or a friend is counted as income | A plain bank transfer from a person has no word in the row that tells it from pay, and the app can count it as income. Change the category on the row to *Maksut yksityishenkilöiltä*: it is then money from a person, and *Raportit* does not count it as earned income. To do that for every row from the sender, write a rule in *Säännöt* with the field *Kauppias*, the sender's name and the category *Maksut yksityishenkilöiltä*. The rule applies to money in only, so what you pay that person stays as it is. Money that moves between your own accounts is *Omat siirrot*, which leaves every total. |
| A loan payment is shown as shopping | The app reads a payment as a loan payment from the lender's name, the words of the row and whether that payee has paid credit to you, so a lender with a plain name and no such history can still show as shopping. Change the category on the row to *Muut lainat ja luotot*, *Asuntolaina*, *Autolaina* or *Opintolaina*. To do it for every payment to that lender, write a rule in *Säännöt* with the lender's name. One fix teaches the app nothing about another lender, so each lender needs its own. |
| A card, an account or a loan is missing, or a card has no limit | The page *Varat ja velat* lists every account, card and loan. *Tilit* holds accounts of the type *Käyttötili*, *Säästötili* and *Muu*, *Luottokortit* accounts of the type *Luottokortti*, and *Lainat* the loans you saved and the connected loan accounts. Check the type under *Asetukset > Pankit ja tilit > Tilit*. A card shows its limit and what is free when the bank gave its limit. A balance that is more than a day old carries its date. Every account has its own row, however little is in it. |
| The block *Erääntyvät maksut* on *Yhteenveto* says "Seuraavat 30 päivää" and not "Palkkapäivään asti" | It counts to the next regular pay. With no regular pay it keeps 30 days and says "Palkkapäivä ei ole tiedossa." When the pay is more than five days late it says "Palkka on myöhässä"; the days it counts are those to the next other salary, or 30 without one. The list *Erääntyvät maksut* on *Laskut* keeps looking 30 days ahead. |
| The notice "Palkanmaksaja vaihtui" is still on *Yhteenveto* | It stays for 120 days after the old payer's last payment. The income report keeps it for twelve months. It goes on its own. |
