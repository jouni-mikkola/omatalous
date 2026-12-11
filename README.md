# Omatalous

Self-hosted personal finance app for Finnish households. It reads bank accounts through PSD2 and sorts the
transactions into money flows. The interface is in Finnish.

<img src="docs/images/overview.png" alt="Yhteenveto with the example household: the balance, a line of the coming days and the bills ahead" width="1000">

<table>
  <tr>
    <td><img src="docs/images/bills.png" alt="Laskut: the bills of a month on a calendar" width="480"></td>
    <td><img src="docs/images/reports.png" alt="Raportit: income and spending by month" width="480"></td>
  </tr>
</table>

<img src="docs/images/overview-phone.png" alt="Yhteenveto on a phone" width="240">

The pictures show the example household the app can load for a first look.

## Features

- Reads balances and transactions through [Enable Banking](https://enablebanking.com). Read-only: the app cannot make payments.
- Works with Nordea, OP, Danske Bank, S-Pankki and the [other Finnish banks](docs/ENABLE_BANKING.md#which-banks)
  Enable Banking offers. It was built with Nordea's data. A bank connection lasts 180 days or less.
- Sorts each transaction into a category and a money flow (consumption, debt, saved, income, borrowed) or a transfer.
- Yhteenveto shows the balance and the days ahead until the next payday as a range, with the bills due before it.
- Laskut lists the bills by day. Tapahtumat lists the transactions. Raportit shows income and spending by month and category.
- Varat ja velat tracks accounts, cards and loans.
- Tarkistettavat is the one list of what the app cannot settle itself, such as an unknown payee.
- Several users in one household, with optional read-only sharing of accounts.
- Loads a statement file (CSV or camt.053) in the browser when a bank gives no account.

## Install

On Windows 10 or 11, download the installer from the newest
[release](https://github.com/jouni-mikkola/omatalous/releases/latest) and run it: [Omatalous on Windows](docs/WINDOWS.md).

On a server: needs Ubuntu Server 26.04 LTS on a machine that stays on (x86-64 or arm64), with 2 GB of memory and 20 GB of disk.
Run this in a terminal on that machine, as your normal user:

```bash
curl -fsSLo omatalous-install.sh https://jouni-mikkola.github.io/omatalous/install.sh && echo "481871f3ed740a5d2fdd91c30ca62253ccd32705f6ff6eeb60747694c77591db  omatalous-install.sh" | sha256sum -c && bash omatalous-install.sh
```

The script is [relay/install.sh](relay/install.sh). The [install guide](docs/INSTALL.md) has each step.

## First run

The installer prints a *Set up* link. Open it on a device in your home network and create the admin user. The empty
first page has *Lataa esimerkkitiedot* to look around with made-up data. To read real transactions, connect a bank
with a free Enable Banking app: [Connecting a bank](docs/ENABLE_BANKING.md).

## Updates

*Asetukset > Palvelin ja ylläpito* shows when a new version is out. Nothing updates before you press *Päivitä*. The
app copies the database first, and *Palauta edellinen versio* goes back.

## Add-on module

An install can load one add-on module (*lisäosa*) that is released outside this repository. It needs a code from
the module's owner, and without one the app loads nothing and makes no request for it: [Add-on modules](docs/MODULES.md).

## Documentation

- [Omatalous on Windows](docs/WINDOWS.md)
- [Connecting a bank](docs/ENABLE_BANKING.md)
- [Security and privacy](docs/SECURITY.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributing](CONTRIBUTING.md) and [development](docs/DEVELOPMENT.md)

The app makes no backups: back up the data folder yourself.

## Licence

[AGPL-3.0-only](LICENSE). Every copy and modified version keeps the attribution "Omatalous, Jouni Mikkola" and a link
to this repository in Asetukset > Turvallisuus. The Nordea logo in `apps/web/public/banks/` is Nordea's trademark and
is not covered by the licence. [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) lists the notices of the packages in the build.
