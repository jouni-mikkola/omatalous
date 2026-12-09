import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkCell } from "../src/components/table/Cells.tsx";
import { MerchantAvatar, initialsOf } from "../src/components/MerchantAvatar.tsx";

describe("MerchantAvatar", () => {
  it("has two initials, without a company form or a word in brackets", () => {
    expect(initialsOf("Prisma Esimerkki")).toBe("PE");
    expect(initialsOf("K-Market Oy")).toBe("KM");
    expect(initialsOf("Elisa")).toBe("EL");
    expect(initialsOf("Äänekosken Ö-kauppa")).toBe("ÄÖ");
    expect(initialsOf("Käyttötili (esimerkki)")).toBe("KÄ");
    expect(initialsOf("Nordea Gold (esimerkki)")).toBe("NG");
    expect(initialsOf("123 456")).toBe("?");
  });

  it("draws MerchantAvatar in MarkCell", () => {
    for (const n of ["Wolt", "Alko", "Apple"]) {
      const mark = renderToStaticMarkup(createElement(MerchantAvatar, { name: n }));
      expect(renderToStaticMarkup(createElement(MarkCell, { name: n }))).toContain(mark);
    }
  });

  it("gives every name its initials on a neutral disc: the series colours are the categories'", () => {
    for (const name of ["Matti Meikäläinen", "Wolt"]) {
      const mark = renderToStaticMarkup(createElement(MerchantAvatar, { name }));
      expect(mark).toContain(`<span class="mk-disc">${initialsOf(name)}</span>`);
      expect(mark).not.toContain("data-tint");
    }
  });
});
