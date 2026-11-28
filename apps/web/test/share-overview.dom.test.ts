/** The viewer's list of accounts shared with them: account and owner, no check boxes. */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ShareOverview } from "../src/pages/settings/ShareOverview.tsx";
import type { Meta } from "../src/types.ts";

afterEach(cleanup);

describe("jaettu sinulle, vain luku", () => {
  it("lists an account shared with the viewer with the owner's name", () => {
    const meta = { sharedAccounts: [{ id: "a1", name: "Ruokatili", ownerName: "Matti" }] } as unknown as Meta;
    render(createElement(ShareOverview, { meta }));
    expect(screen.getAllByText("Ruokatili").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Matti").length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("shows nothing when no account is shared", () => {
    const { container } = render(createElement(ShareOverview, { meta: { sharedAccounts: [] } as unknown as Meta }));
    expect(container.textContent).toBe("");
  });
});
