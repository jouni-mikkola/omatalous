/** Rows that arrive while a picked bank file is on screen must not remount the page (`holdsPage`). */
import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { t } from "../src/text.ts";
import { holdsPage } from "../src/open-sync.ts";
import { BankRows, freeDefaultName } from "../src/pages/settings/BankFile.tsx";
import { CardRows } from "../src/pages/settings/CardFile.tsx";

describe("holdsPage", () => {
  it("is false on a bare page and true while a picked bank file is shown", () => {
    expect(holdsPage(document)).toBe(false);
    const meta = { accounts: [] } as unknown as Parameters<typeof BankRows>[0]["meta"];
    const view = render(createElement(BankRows, { text: "Päivä;Summa\n1.1.2025;-5,00\n", meta, onChange: () => {} }));
    expect(holdsPage(document)).toBe(true);
    view.unmount();
    expect(holdsPage(document)).toBe(false);
  });

  it("leaves the save button enabled while a new account has no name", () => {
    const meta = { accounts: [] } as unknown as Parameters<typeof BankRows>[0]["meta"];
    const view = render(createElement(BankRows, { text: "Päivä;Summa;Saaja\n03.09.2026;-5,00;Kauppa\n", meta, onChange: () => {} }));
    const save = view.getByRole("button", { name: t("card_file.save") });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    view.unmount();
    // a second unnamed file gets an account of its own
    expect(freeDefaultName("Tiedoston tili", ["Tiedoston tili", "Tiedoston tili 2"])).toBe("Tiedoston tili 3");
  });

  it("is true while a picked card file is shown", () => {
    const meta = { accounts: [] } as unknown as Parameters<typeof CardRows>[0]["meta"];
    const view = render(createElement(CardRows, { text: "Päivä;Summa\n1.1.2025;-5,00\n", meta, onChange: () => {} }));
    expect(holdsPage(document)).toBe(true);
    view.unmount();
    expect(holdsPage(document)).toBe(false);
  });
});
