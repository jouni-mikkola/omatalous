/** The split editor of a row (ADR 0032): the split is saved only when the parts add up to the row. Sums are made up. */
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { expect, it } from "vitest";
import { RowSplit } from "../src/pages/transactions/RowSplit.tsx";
import type { Category, TransactionItem } from "../src/types.ts";
import "./dom-kit.ts";

const categories = [
  { id: "groceries", label: "Ruoka", kind: "expense" },
  { id: "home", label: "Koti", kind: "expense" },
] as unknown as Category[];
const row = { id: "shop", own: true, amountCents: -10_000, category: "groceries", isTransfer: false } as unknown as TransactionItem;

it("keeps the save button disabled until the parts add up to the row", () => {
  render(createElement(RowSplit, { t: row, categories, onSaved: () => {}, onClose: () => {} }));
  const save = screen.getByRole("button", { name: "Tallenna jako" }) as HTMLButtonElement;
  const amount = (n: number) => screen.getByLabelText(`Osa ${n}: Summa`);
  fireEvent.change(amount(1), { target: { value: "80" } });
  fireEvent.change(screen.getByLabelText("Osa 2: Kategoria"), { target: { value: "home" } });
  fireEvent.change(amount(2), { target: { value: "10" } });
  expect(save.disabled).toBe(true);
  fireEvent.change(amount(2), { target: { value: "20" } });
  expect(save.disabled).toBe(false);
});

it("fills the first part with what the others leave and says what is missing", () => {
  render(createElement(RowSplit, { t: row, categories, onSaved: () => {}, onClose: () => {} }));
  expect(screen.getByText("Valitse kategoria jokaiselle osalle")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Osa 2: Summa"), { target: { value: "30" } });
  expect((screen.getByLabelText("Osa 1: Summa") as HTMLInputElement).value).toBe("70,00");
});
