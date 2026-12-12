/**
 * Work that runs once after a new version starts. Bank data is stored as
 * the bank sent it; merchant names, categories and transfer flags are
 * derived from it. A new version may derive them better (new rules, better
 * name cleaning), so after a version change every member's derived fields
 * are recomputed, and so is the folded search text. Choices the user made
 * (category_source = 'user', own rules) are kept. Idempotent and cheap:
 * only changed rows are written.
 *
 * A run that is killed halfway (an update's stop timeout, an out-of-memory kill) is picked up again: the lock
 * a dead process leaves is cleared at start (services/recovery.ts), each finished user is remembered under
 * `app_build:<user id>`, and the hourly tick calls this again while the build differs.
 */
import { fillEnvelopeMerchants, isLookupName, mergeMerchantVariants, normalizeMerchant } from "@banking/core";
import { atOrAbove } from "../db/migrate.ts";
import type { FinanceRepo } from "../db/finance-repo.ts";
import { bankRowFields, bankTxnCode, counterpartyBusinessId } from "../connectors/enable-banking/mapper.ts";
import type { EbTransaction } from "../connectors/enable-banking/types.ts";
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { yieldToLoop } from "../platform/yield.ts";
import type { Services } from "./context.ts";
import { bankReferenceKey } from "./bank-occurrences.ts";
import { reprocessLocked, withUserLock } from "./enrich.ts";

const BUILD_KEY = "app_build";
const LOCK_KEY = "upgrade_lock";
/** The Enable Banking connector's id as its rows carry it in `source` (a connector id is stored and never renamed). */
const EB_SOURCE = "enablebanking";

/**
 * Whether every member's derived fields were last computed by this build. Until the upgrade tasks have
 * finished, stored categories may differ from what the current rules give, and the shortcut for a single
 * change (services/enrich.ts) must not start from them.
 */
export async function derivedStateIsCurrent(s: Services): Promise<boolean> {
  return (await s.settings.get(BUILD_KEY)) === s.build.id;
}

/**
 * A data step of one user: it declares the lowest build it may run from, as a migration declares its compat floor.
 * A build below the floor leaves the step alone, so a step written for a later release can sit in the tree before its
 * release without touching a household's data. `run` returns how many things it changed.
 */
interface DataStep {
  name: string;
  /** The lowest release (x.y.z) of the build that may run the step; a build id's `+` suffix is not read. */
  floor: string;
  run(repo: FinanceRepo, timeZone: string): Promise<number>;
}

/** The parts of a stored Enable Banking row that `bankRowFields` reads, by name and JSON path: nothing else of the payload is read back. */
const ROW_FIELD_PATHS = {
  status: "$.status",
  credit_debit_indicator: "$.credit_debit_indicator",
  transaction_amount: "$.transaction_amount",
  booking_date: "$.booking_date",
  value_date: "$.value_date",
  transaction_date: "$.transaction_date",
  balance_after_transaction: "$.balance_after_transaction",
  bank_transaction_code: "$.bank_transaction_code",
  debtor_account: "$.debtor_account",
  creditor_account: "$.creditor_account",
} as const;

/** The parts of a stored Enable Banking row that `counterpartyBusinessId` reads. */
const BUSINESS_ID_PATHS = {
  credit_debit_indicator: "$.credit_debit_indicator",
  transaction_amount: "$.transaction_amount",
  creditor: "$.creditor",
  debtor: "$.debtor",
} as const;

/** The first release: a step that has no later floor. */
const FROM_START = "0.1.0";

const DATA_STEPS: readonly DataStep[] = [
  {
    name: "bankReferences",
    floor: FROM_START,
    run: (repo) => repo.fillBankReferences(EB_SOURCE, bankReferenceKey),
  },
  {
    // A row fetched by a version that did not store the bank's own code (before migration 0015, or after a rollback
    // to such a version) has it in the payload. Every run reads the rows still without one, before the history is
    // read, so the categorising below sees the codes. A file's rows have no such payload.
    name: "bankCodes",
    floor: FROM_START,
    run: (repo) => repo.fillBankCodes(EB_SOURCE, "$.bank_transaction_code", (field) => bankTxnCode(field as EbTransaction["bank_transaction_code"])),
  },
  {
    // The same for the purchase day, the running balance, the bank's row type and the paying card (migration 0039): a
    // row fetched before they were stored, or by an older version after a rollback, has them in its payload.
    name: "bankRowFields",
    floor: FROM_START,
    run: (repo, timeZone) => repo.fillBankRowFields(EB_SOURCE, ROW_FIELD_PATHS, (parts) => bankRowFields(parts as EbTransaction, timeZone)),
  },
  {
    // The same for the counterpart's business id (migration 0040): a row fetched before it was stored has it in the
    // payload, in the `organisation_id` of the creditor or the debtor.
    name: "businessIds",
    floor: FROM_START,
    run: (repo) => repo.fillBusinessIds(EB_SOURCE, BUSINESS_ID_PATHS, (parts) => counterpartyBusinessId(parts as EbTransaction)),
  },
  {
    // A loan account stored at a plus, as an earlier version took the bank's word for it, is a debt of zero to the readers
    // (core `creditAccountLoan`): it takes the minus that the sync stores now. Nothing is above zero after one run.
    name: "loanBalances",
    floor: FROM_START,
    run: (repo) => repo.negateLoanBalances(),
  },
  {
    // The balance an account holds today is the first row of its history: one `account_balances` row from the stored
    // balance, of type OTHR with no reference day, so nothing reads it as the bank's word for a day. A balance already
    // recorded stays, and an account in another currency has none (its stored figure is not known to be euros).
    name: "balanceSeed",
    floor: "0.46.0",
    run: (repo) => repo.seedBalancesFromAccounts(),
  },
];

/** The settings keys under which earlier versions stored which notices a user had marked as read and which notices had been sent outside the browser. */
const READ_MARK_PREFIXES = ["notice_fail_seen:", "notice_health_seen:", "notice_sent:"] as const;

/** The settings keys of the built-in backups that earlier versions kept: the sealed target and key of the copy to another machine, and the days of the last copies. Nothing reads them now, and the sealed key goes with them. */
const RETIRED_BACKUP_KEYS = ["instance_offsite", "offsite_day", "backup_day", "copy_check", "copy_check_week"] as const;

/** The settings keys of the remote access that earlier versions kept: the record, its lock and the sealed Cloudflare API token. Nothing reads them now, and the sealed token goes with them. */
const RETIRED_REMOTE_ACCESS_KEYS = ["remote_access", "remote_access_lock", "instance_cloudflare"] as const;

/** The settings keys of the notices outside the browser that earlier versions kept: the sealed address and token, and the time the disk condition began. Nothing reads them now, and the sealed values go with them. */
const RETIRED_NOTICES_KEYS = ["instance_notices", "health_since"] as const;

/** The release from which every build clears what hangs on a real account that nobody holds any more. */
const SWEEP_FLOOR = "0.46.0";

/** The release a build id names: "0.45.0+3fa9c1" and "0.45.0" are 0.45.0. */
const releaseOf = (buildId: string): string => buildId.split("+")[0]!;

export interface UpgradeResult {
  users: number;
  merchantsRenamed: number;
  recategorised: number;
  /** Rows that got the bank's own code from their stored payload. */
  bankCodes: number;
  /** Loan accounts whose stored balance was a plus and became a minus. */
  loanBalances: number;
  /** Rows of the tables keyed by a real account that no account held, deleted (zero below the sweep's floor). */
  unheldKeysSwept: number;
  /** What each step that ran changed, by name (the two above are in it as well). */
  steps: Record<string, number>;
  /** The steps this build left alone because its release is below their floor. */
  skipped: string[];
}

/**
 * The page's last update is read from the requests it made. An update done by hand on the host leaves none, so the
 * first start of the new build adds one, worded as the helper words its own ("Päivitetty: a → b."). It is added only
 * where an earlier build ran (`previousBuild`), and only when the newest successful update does not already end in
 * this version, which is the case after one the page made. An update of the page that is still queued or running is
 * not ended yet: the helper reports it after this build is healthy, and that report is the row's own result.
 * Nothing is added then.
 */
async function recordHandUpdate(s: Services, previousBuild: string | null, buildId: string): Promise<void> {
  if (previousBuild === null) return;
  const from = releaseOf(previousBuild);
  const to = releaseOf(buildId);
  if (from === to) return;
  const summary = `Päivitetty: ${from} → ${to}.`;
  await s.ops.recordUpdateOnce({ id: `op_${randomBytes(8).toString("hex")}`, at: s.now().toISOString(), summary, summaryEnd: `→ ${to}.` });
}

export async function runUpgradeTasks(s: Services, buildId: string, steps: readonly DataStep[] = DATA_STEPS): Promise<UpgradeResult | null> {
  const previousBuild = await s.settings.get(BUILD_KEY);
  if (previousBuild === buildId) return null;
  // one process does it; another one started at the same time (a CLI command) skips
  if (!(await s.settings.tryLock(LOCK_KEY, 10 * 60_000))) {
    console.log(`upgrade tasks for ${buildId} skipped: another run holds ${LOCK_KEY}. The hourly tick tries again.`);
    return null;
  }
  try {
    const result: UpgradeResult = { users: 0, merchantsRenamed: 0, recategorised: 0, bankCodes: 0, loanBalances: 0, unheldKeysSwept: 0, steps: {}, skipped: [] };
    const release = releaseOf(buildId);
    const due = steps.filter((step) => atOrAbove(release, step.floor));
    result.skipped = steps.filter((step) => !due.includes(step)).map((step) => step.name);
    // A name an earlier version sent to the trade register and this one refuses (a person's name, the name of a way to
    // pay) must not stay stored with its answer. The answers are shared, so this runs once, before any user's reprocess.
    await s.industry.keepOnly(isLookupName);
    // a notice can no longer be marked as read, so the marks an earlier version stored are read by nothing and go
    for (const prefix of READ_MARK_PREFIXES) for (const key of await s.settings.keysWithPrefix(prefix)) await s.settings.delete(key);
    for (const key of RETIRED_BACKUP_KEYS) await s.settings.delete(key);
    for (const key of RETIRED_REMOTE_ACCESS_KEYS) await s.settings.delete(key);
    for (const key of RETIRED_NOTICES_KEYS) await s.settings.delete(key);
    // the prepared change of remote access an earlier version left for the helper (it holds a tunnel token)
    if (s.backupDir) rmSync(join(dirname(s.backupDir), "ops", "access-request.json"), { force: true });
    // a build before these tables deletes accounts without knowing them: what hangs on such a key goes once per build
    if (atOrAbove(release, SWEEP_FLOOR)) result.unheldKeysSwept = await s.household.sweepUnheldKeys();
    for (const user of await s.users.list()) {
      // finished by an earlier run of this build that was cut short
      if ((await s.settings.get(`${BUILD_KEY}:${user.id}`)) === buildId) continue;
      const repo = s.finance(user.id);
      // one read of the history serves the renaming, the search text and the categorising, and the user's lock keeps
      // an edit or an import from running in between while the event loop is given back
      await withUserLock(user.id, async () => {
        // the steps first, before the history is read: the categorising below sees what they changed
        for (const step of due) result.steps[step.name] = (result.steps[step.name] ?? 0) + (await step.run(repo, s.instance.current.timezone));
        const rows = await repo.allTransactionsWithSearchText();
        // the rows that get a new name, which they take once the rules of merged names are settled (below)
        const moved: [row: (typeof rows)[number], merchant: string][] = [];
        const names = new Map<string, Set<string>>();
        // the same text repeats across a history: derive each name once
        const derived = new Map<string, string>();
        const derivedNames: string[] = [];
        for (const [i, t] of rows.entries()) {
          if (i % 4000 === 3999) await yieldToLoop();
          const key = `${t.counterparty ?? "\u0001"}\u0000${t.description ?? "\u0001"}`;
          let merchant = derived.get(key);
          if (merchant === undefined) derived.set(key, (merchant = normalizeMerchant(t.counterparty, t.description)));
          derivedNames.push(merchant);
        }
        // a row of only a card's currency, country and city takes the merchant of the same card's row of the same sum
        const filled = fillEnvelopeMerchants(rows.map((t, i) => ({ ...t, merchant: derivedNames[i]! })));
        // names of one merchant written differently (a cut or reordered person's name, AE for Ä) take one name
        const named = rows.map((t, i) => ({ id: t.id, merchant: filled.get(t.id) ?? derivedNames[i]! }));
        const variants = mergeMerchantVariants(named);
        for (const [i, t] of rows.entries()) {
          const merchant = variants.get(t.id) ?? named[i]!.merchant;
          // unchanged rows count too: if some rows keep the old name, the rule must stay on it
          const set = names.get(t.merchant);
          if (set) set.add(merchant);
          else names.set(t.merchant, new Set([merchant]));
          if (merchant !== t.merchant) moved.push([t, merchant]);
        }
        const { renames, merged, groups } = followingNames(names);
        // Names that become one name: their rules, marks and states are copied to it and stay on the old names too. Where
        // the old names chose differently the new name gets no rule, and each name's rule is settled onto its own rows.
        const conflicts = await repo.copyMerchantRules(groups);
        const copies = new Map([...groups].flatMap(([to, from]) => from.filter((name) => name !== to).map((name) => [name, to] as const)));
        await repo.copyMerchantMarks(groups);
        // The rules of other names that become one name with others are settled while the rows still carry the old names. The
        // in-memory rows get the same choice, so the categorising below starts from what is stored.
        const settled = await repo.settleMerchantRules(new Set([...[...merged].filter((name) => !copies.has(name)), ...conflicts]), new Set(copies.keys()));
        for (const [t, merchant] of moved) {
          const category = settled(t);
          if (category !== undefined) {
            t.category = category;
            t.categorySource = "user";
          }
          t.merchant = merchant;
        }
        await repo.updateMerchants(moved.map(([t, merchant]) => ({ id: t.id, merchant })));
        // rows from before search_text existed, and the names just re-derived
        await repo.writeSearchText(rows);
        await repo.renameMerchantRules(renames);
        // 0.8.3 and older let a category for one unnamed row become a rule for every unnamed row. The rule has no effect now
        // (core `compileRules`); deleting it is what lets the rows it moved return to automatic in the reprocess below,
        // and it needs no migration, so a rollback keeps working. Rows set by hand are not touched by the reprocess.
        await repo.deleteUnknownMerchantRules();
        await repo.renameMerchantMarks(renames);
        result.recategorised += (await reprocessLocked(repo, s.settings, rows)).changed;
        result.merchantsRenamed += moved.length;
      });
      result.users++;
      await s.settings.set(`${BUILD_KEY}:${user.id}`, buildId);
    }
    // before the build is stored: a stop between the two leaves the build unrecorded, so the next start tries again,
    // and the check in the statement keeps that second try from adding the row twice
    await recordHandUpdate(s, previousBuild, buildId);
    await s.settings.set(BUILD_KEY, buildId);
    result.bankCodes = result.steps.bankCodes ?? 0;
    result.loanBalances = result.steps.loanBalances ?? 0;
    return result;
  } finally {
    await s.settings.delete(LOCK_KEY);
  }
}

/**
 * What becomes of the household's choices on exact old names. `names` holds every stored name with the new names its
 * rows get. A rule, a mark, or a loan's series follows its name (`renames`) when every row of the
 * name got the same new name and no other old name got it too. When two or more old names become one, what the
 * household chose for one of them would reach the rest and could not be told apart again: those names (`merged`) keep
 * their marks, and their rules are settled onto the rows instead. A name some rows keep stays as it is.
 * `groups` lists, for each new name that old names became, those old names and the new name too when it has rows: what
 * the household chose on them is copied to the new name when they all chose the same (`copyMerchantRules`,
 * `copyMerchantMarks`), and the old keys stay.
 */
function followingNames(names: ReadonlyMap<string, ReadonlySet<string>>): { renames: Map<string, string>; merged: Set<string>; groups: Map<string, string[]> } {
  const sources = new Map<string, number>();
  for (const to of names.values()) for (const name of to) sources.set(name, (sources.get(name) ?? 0) + 1);
  const renames = new Map<string, string>();
  const merged = new Set<string>();
  const groups = new Map<string, string[]>();
  for (const [from, to] of names) {
    if (to.has(from)) continue;
    if ([...to].some((name) => sources.get(name)! > 1)) {
      merged.add(from);
      // the new name itself is one of the names when it has rows of its own
      if (to.size === 1) {
        const target = [...to][0]!;
        groups.set(target, [...(groups.get(target) ?? (names.has(target) ? [target] : [])), from]);
      }
    } else if (to.size === 1) renames.set(from, [...to][0]!);
  }
  return { renames, merged, groups };
}

/** The start-up and hourly-tick entry: runs the tasks when the build differs and says what happened. Never throws. */
export async function upgradeAndLog(s: Services): Promise<void> {
  try {
    const r = await runUpgradeTasks(s, s.build.id);
    if (r) console.log(`upgrade to ${s.build.version}: ${r.users} users, ${r.merchantsRenamed} merchant names and ${r.recategorised} categories updated, ${r.bankCodes} bank codes read from stored rows`);
  } catch (err) {
    console.error("upgrade tasks failed, the hourly tick tries again:", err);
  }
}
