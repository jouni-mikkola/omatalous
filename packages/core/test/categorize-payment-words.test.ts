/** Payment words that banks write as compounds or cut short, and processors that hide the shop. Every row is made up. */
import { describe, expect, it } from "vitest";
import type { Account } from "../src/types.ts";
import { row, run } from "./flow-helpers.ts";

const checking: Account = { id: "chk", name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking", bank: "Nordea" };

/** The category of one row on an account of Nordea. */
const categoryOf = (euros: number, description: string, counterparty: string | null = null) =>
  run([row("chk", "2026-09-05", euros, description, counterparty)], [checking]).final[0]!.category;

describe("salary, fees and interest written as compounds", () => {
  it.each(["Kuukausipalkka", "Tuntipalkka", "Palkanmaksu", "Vuosilomakorvaus"])("%s from an employer is salary", (text) => {
    expect(categoryOf(1800, text, "Esimerkki Oy")).toBe("salary");
  });

  it("a compound fee at the household's bank is a fee, a loan instalment is not", () => {
    expect(categoryOf(-5, "Pankkipalvelumaksu", "Nordea Bank Oyj")).toBe("fees");
    expect(categoryOf(-4, "Hallinnointipalkkio", "Nordea Bank Oyj")).toBe("fees");
    expect(categoryOf(-300, "Eramaksu", "Nordea Bank Oyj")).not.toBe("fees");
  });

  it("interest paid in a compound is investment income", () => {
    expect(categoryOf(3, "Tililuottokorko", "Esimerkkipankki")).toBe("investment_income");
  });

  it("a move between own accounts in the bank's 'between' wording is a transfer", () => {
    expect(categoryOf(-100, "Siirto omien tilien välillä")).toBe("transfer");
  });
});

describe("names the bank cuts or a processor hides", () => {
  it.each(["JYVASKYLAN SEPPALAN AP", "VAAJAKOSKEN APTEE", "JYVASKYLAN VII KELJON APT"])("cut pharmacy %s is health", (text) => {
    expect(categoryOf(-9, text)).toBe("health");
  });

  it("the shop behind Viva Wallet or Teya is read, not the processor", () => {
    expect(categoryOf(-30, "TEYA *Kahvila Nokka")).toBe("restaurants");
    const viva = run([row("chk", "2026-09-05", -30, "VIVA*Kukkakauppa Ilo Helsinki")], [checking]).final[0]!;
    expect(viva.merchant).toBe("Kukkakauppa Ilo");
  });

  it("a general merchandise chain and a ticket service are not unknown", () => {
    expect(categoryOf(-20, "Karkkainen")).toBe("shopping");
    expect(categoryOf(-20, "CHF*Kide.App")).toBe("entertainment");
  });

  it("a cashback from a company is a reimbursement", () => {
    expect(categoryOf(50, "Cashback kampanja", "Esimerkki Oy")).toBe("reimbursements");
  });
});
