/** The who-sees-what panel: the owner's boxes for every account, and the viewer's read-only label with the owner's name. */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ShareOverview } from "../src/pages/settings/ShareOverview.tsx";
import type { Meta } from "../src/types.ts";

const members = [
  { id: "u1", displayName: "Matti" },
  { id: "u2", displayName: "Elisa" },
];

afterEach(cleanup);

describe("Kuka näkee mitä", () => {
  it("shows the owner a box per account and member", () => {
    const meta = { user: { id: "u1" }, members, shares: [{ accountId: "a1", userId: "u2" }], accounts: [{ id: "a1", name: "Ruokatili" }, { id: "a2", name: "Säästö" }], sharedAccounts: [] } as unknown as Meta;
    render(createElement(ShareOverview, { meta, onChange: () => {} }));
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    expect(screen.getByText("Säästö")).toBeTruthy();
  });

  it("labels an account shared with the viewer as read-only with the owner's name", () => {
    const meta = { user: { id: "u2" }, members, shares: [], accounts: [], sharedAccounts: [{ id: "a1", name: "Ruokatili", ownerName: "Matti" }] } as unknown as Meta;
    render(createElement(ShareOverview, { meta, onChange: () => {} }));
    expect(screen.getByText(/Ruokatili: jaettu sinulle, vain luku \(omistaja Matti\)/)).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});
