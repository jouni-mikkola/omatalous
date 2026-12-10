import { describe, expect, it } from "vitest";
import { newSetupAccounts, parseSetupSubject, setupQuestions, setupSubject, setupUseOf } from "../src/setup.ts";
import type { AccountUse } from "../src/types.ts";

const ME = "u-me";
const user = (userId: string | null, weight = 1) => ({ userId, label: userId ?? "Muu tilinomistaja", weight });
const account = (id: string, use: AccountUse, type: "checking" | "loan" = "checking") => ({ id, name: id, bank: "Pankki", digits: "1234", type, balanceCents: 10_000, use });
const lender = (key: string, plan = false) => ({ key, payee: "Malli Rahoitus Oy", kind: "consumer" as const, baseCents: 40_000, monthlyCents: 45_000, lastDate: "2026-11-10", plan });

describe("the questions of Aloitus", () => {
  const own: AccountUse = { users: [user(ME)], source: "owner" };
  const joint: AccountUse = { users: [user(ME), user(null)], source: "bank", split: "unknown", mode: "source" };

  it("proposes whose an account is from who has a part of it", () => {
    expect(setupUseOf(own, ME)).toBe("own");
    expect(setupUseOf(joint, ME)).toBe("joint");
    expect(setupUseOf({ users: [user(null)], source: "said" }, ME)).toBe("other");
    expect(setupUseOf({ users: [user(ME), user("u-other", 0)], source: "said" }, ME)).toBe("own");
  });

  it("asks every account nobody said the use of and every lender the rows propose, and counts the open ones", () => {
    const q = setupQuestions(ME, [account("a", own), account("b", joint), account("c", { ...own, source: "said" }), account("l", own, "loan")], [lender("out:a:Malli#40000"), lender("out:a:Osamaksu#3000", true)], 2, []);
    expect(q.accounts.map((a) => [a.id, a.use, a.state])).toEqual([["a", "own", "open"], ["b", "joint", "open"], ["c", "own", "done"]]);
    expect(q.loans).toEqual([{ key: "out:a:Malli#40000", name: "Malli Rahoitus Oy", kind: "consumer", kindUnknown: false, baseCents: 40_000, monthlyCents: 45_000, lastDate: "2026-11-10", state: "open" }]);
    expect(q).toMatchObject({ open: 3, savedLoans: 2 });
  });

  it("Myöhemmin sets a question aside and leaves it listed", () => {
    const marks = [{ subject: setupSubject("account", "a"), mark: "dismissed" as const }, { subject: setupSubject("loan", "out:a:Malli#40000"), mark: "dismissed" as const }];
    const q = setupQuestions(ME, [account("a", own), account("b", own)], [lender("out:a:Malli#40000")], 0, marks);
    expect(q.accounts.map((a) => a.state)).toEqual(["later", "open"]);
    expect(q.loans.map((l) => l.state)).toEqual(["later"]);
    expect(q.open).toBe(1);
  });

  it("asks the queue's payers and transfers in its own steps, each set aside by its own mark", () => {
    const queue = { income: [{ id: "payer:name:malli oy", kind: "payer" }, { id: "payer:iban:FI00", kind: "payer" }], transfers: [{ id: "split:a:in:x", kind: "split" }] };
    const q = setupQuestions(ME, [account("a", own)], [lender("out:a:Malli#40000")], 0, [{ subject: setupSubject("income", "payer:iban:FI00"), mark: "dismissed" }], queue);
    expect(q.income.map((i) => [i.id, i.state, i.item.kind])).toEqual([["payer:name:malli oy", "open", "payer"], ["payer:iban:FI00", "later", "payer"]]);
    expect(q.transfers.map((i) => [i.id, i.state])).toEqual([["split:a:in:x", "open"]]);
    expect(q.open).toBe(4);
  });

  it("names the accounts that came after Aloitus was gone through, and none before", () => {
    const named = (name: string, state: "open" | "later" | "done") => ({ name, state });
    expect(newSetupAccounts([named("Käyttötili", "open"), named("Säästötili", "open")])).toEqual([]);
    expect(newSetupAccounts([named("Käyttötili", "done"), named("Säästötili", "open"), named("Kortti", "later")])).toEqual(["Säästötili"]);
    expect(newSetupAccounts([named("Käyttötili", "done")])).toEqual([]);
  });

  it("reads its own subjects and no other", () => {
    expect(parseSetupSubject(setupSubject("loan", "out:a:Malli#40000"))).toEqual({ step: "loan", id: "out:a:Malli#40000" });
    expect(parseSetupSubject(setupSubject("income", "payer:name:malli oy"))).toEqual({ step: "income", id: "payer:name:malli oy" });
    expect(parseSetupSubject("question:setup:bills:x")).toBeNull();
    expect(parseSetupSubject("question:mortgage")).toBeNull();
  });
});
