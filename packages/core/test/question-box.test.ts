import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../src/categories.ts";
import { type QuestionRoute, resolveQuestion } from "../src/question-box.ts";

const TODAY = "2026-12-10";
const known = {
  merchants: ["K-Citymarket Seppälä", "Elisa", "Prisma Kortepohja", "S-market Kortepohja", "Netflix", "Alepa", "Lidl", "Veikkaus Oy", "Nordea Lainat", "Nordea Rahoitus"],
  categories: CATEGORIES.map(({ id, label, kind }) => ({ id, label, kind })),
  pages: [{ id: "extra", label: "Ohjelmat" }],
};
const at = (page: string, params: Record<string, string> = {}): QuestionRoute => ({ page, params });
const tx = (params: Record<string, string>) => at("transactions", params);
const CARDS = at("reports", { story: "1" });
const NOV = { from: "2026-11-01", to: "2026-11-30" };
const YEAR = { from: "2026-01-01", to: "2026-12-31" };

// phrase, where it lands: payees in any case and with typos, categories, months and years, pages, the cards of the year, and the text search
const TABLE: [string, QuestionRoute][] = [
  ["Mitä K-Citymarket 2026", tx({ merchant: "K-Citymarket Seppälä", ...YEAR })],
  ["k-citymarket", tx({ merchant: "K-Citymarket Seppälä" })],
  ["K-Citymarketissa 2026", tx({ merchant: "K-Citymarket Seppälä", ...YEAR })],
  ["kcitymarket", tx({ merchant: "K-Citymarket Seppälä" })],
  ["k citymarket marraskuussa", tx({ merchant: "K-Citymarket Seppälä", ...NOV })],
  ["citymarkett", tx({ merchant: "K-Citymarket Seppälä" })],
  ["elisa", tx({ merchant: "Elisa" })],
  ["Elisalle", tx({ merchant: "Elisa" })],
  ["paljonko maksoin Elisalle", tx({ merchant: "Elisa" })],
  ["elsa 2025", tx({ merchant: "Elisa", from: "2025-01-01", to: "2025-12-31" })],
  ["ELISA marraskuu", tx({ merchant: "Elisa", ...NOV })],
  ["prismassa", tx({ merchant: "Prisma Kortepohja" })],
  ["Prisma viime vuonna", tx({ merchant: "Prisma Kortepohja", from: "2025-01-01", to: "2025-12-31" })],
  ["s-market", tx({ merchant: "S-market Kortepohja" })],
  ["market", tx({ merchant: "S-market Kortepohja" })],
  ["netflixiin", tx({ merchant: "Netflix" })],
  ["Netflx tässä kuussa", tx({ merchant: "Netflix", from: "2026-12-01", to: "2026-12-31" })],
  ["alepassa joulukuussa", tx({ merchant: "Alepa", from: "2026-12-01", to: "2026-12-31" })],
  ["lidl viime kuussa", tx({ merchant: "Lidl", ...NOV })],
  ["ruokakauppa marraskuu", tx({ category: "groceries", ...NOV })],
  ["ruokakaupassa marraskuussa", tx({ category: "groceries", ...NOV })],
  ["ruoka 2026", tx({ category: "groceries", ...YEAR })],
  ["Ravintolat ja kahvilat", tx({ category: "restaurants" })],
  ["kahvilassa tammikuussa", tx({ category: "restaurants", from: "2026-01-01", to: "2026-01-31" })],
  ["bensa", tx({ category: "car" })],
  ["apteekki helmikuu 2025", tx({ category: "health", from: "2025-02-01", to: "2025-02-28" })],
  ["vuokra", tx({ category: "housing" })],
  ["tammikuu", tx({ from: "2026-01-01", to: "2026-01-31" })],
  ["lokakuussa", tx({ from: "2026-10-01", to: "2026-10-31" })],
  ["marrakuu", tx(NOV)],
  ["tulot", at("reports", { q: "tulot" })],
  ["tulot marraskuu", tx({ kind: "income", ...NOV })],
  ["menot", at("reports", { q: "menot" })],
  ["menot marraskuussa", tx(NOV)],
  ["laskut", at("bills")],
  ["Mitä laskuja", at("bills")],
  ["lainat", at("balances")],
  ["velat", at("balances")],
  ["säännöt", tx({ view: "rules" })],
  ["kauppiaat", tx({ view: "merchants" })],
  ["asetukset", at("settings/banks")],
  ["tarkistettavat", at("review")],
  ["suurin ostos", CARDS],
  ["nordea", tx({ q: "nordea" })],
  ["nordea lainat", tx({ merchant: "Nordea Lainat" })],
  ["palkka", tx({ category: "salary", kind: "income" })],
  ["ohjelmat", at("extra")],
  ["ohjelmien", at("extra")],
  ["raportit", at("reports")],
  ["suurin ostos 2026", CARDS],
  ["Suurimmat ostokset", CARDS],
  ["2026", CARDS],
  ["tänä vuonna", CARDS],
  ["vuosi", CARDS],
  ["2025", tx({ from: "2025-01-01", to: "2025-12-31" })],
  ["", at("transactions")],
  ["xylofoni", tx({ q: "xylofoni" })],
  ["xylofoni marraskuu", tx({ q: "xylofoni", ...NOV })],
  ["Mitä ostin kioskilta", tx({ q: "ostin kioskilta" })],
];

describe("resolveQuestion", () => {
  it("has the phrasings its table says", () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(30);
    for (const [phrase, route] of TABLE) expect(resolveQuestion(phrase, known, TODAY), phrase).toEqual(route);
  });

  it("reads a month that has not begun this year as last year's", () => {
    expect(resolveQuestion("tammikuu", known, "2026-01-05")).toEqual(tx({ from: "2026-01-01", to: "2026-01-31" }));
    expect(resolveQuestion("viime kuussa", known, "2026-01-05")).toEqual(tx({ from: "2025-12-01", to: "2025-12-31" }));
    expect(resolveQuestion("joulukuu", known, "2026-01-05")).toEqual(tx({ from: "2025-12-01", to: "2025-12-31" }));
  });
});
