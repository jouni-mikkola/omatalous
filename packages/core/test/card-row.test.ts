/** What a card account's row says of itself in its text (`cardRowText`) and the card's home country (`homeCountryOf`). Made-up rows. */
import { describe, expect, it } from "vitest";
import { cardRowText, homeCountryOf } from "../src/index.ts";

describe("the text of a card account's row", () => {
  it("reads the kind and the country of a purchase, a refund and money the card sent on", () => {
    expect(cardRowText("Osto FIN KUOPIO KUKKAKAUPPA ILO OY KUOPIO")).toEqual({ kind: "purchase", country: "FIN", original: null });
    expect(cardRowText("Hyvitys SWE STOCKHOLM EXAMPLE AB")).toEqual({ kind: "refund", country: "SWE", original: null });
    expect(cardRowText("Siirto kortilta IRL Dublin Lompakko**1234*")).toEqual({ kind: "sent", country: "IRL", original: null });
  });

  it("reads the sum in the currency of the purchase, with a comma, a point, thousands or no decimals", () => {
    expect(cardRowText("USD 20,00 Osto USA SAN FRANCISCO EXAMPLECO")?.original).toEqual({ currency: "USD", amount: 20 });
    expect(cardRowText("GBP 1 234.56 Osto GBR LONDON EXAMPLE LTD")?.original).toEqual({ currency: "GBP", amount: 1234.56 });
    expect(cardRowText("JPY 1500 Hyvitys JPN TOKYO EXAMPLE")).toEqual({ kind: "refund", country: "JPN", original: { currency: "JPY", amount: 1500 } });
  });

  it("is null for a text of another shape: no country code, no leading word, a bank that writes its rows another way", () => {
    expect(cardRowText("Osto XYZ JOKIN KAUPPA")).toBeNull();
    expect(cardRowText("ABC 20,00 Osto USA SEATTLE EXAMPLE")).toBeNull();
    expect(cardRowText("K-MARKET KAMPPI HELSINKI")).toBeNull();
    expect(cardRowText("KORTTIOSTO 12.03. EXAMPLE STORE STOCKHOLM SE")).toBeNull();
    expect(cardRowText("Osto FIN")).toBeNull();
    expect(cardRowText(null)).toBeNull();
  });
});

describe("the country a card is at home in", () => {
  it("is the one over half of its rows name, whatever country that is", () => {
    expect(homeCountryOf(["FIN", "FIN", "FIN", "USA", "IRL", "FIN"])).toBe("FIN");
    expect(homeCountryOf(["SWE", "SWE", "SWE", "SWE", "FIN"])).toBe("SWE");
  });

  it("is unknown for a card with a few rows or with no country over half", () => {
    expect(homeCountryOf(["FIN", "FIN", "USA"])).toBeNull();
    expect(homeCountryOf(["FIN", "FIN", "USA", "USA", "IRL", "SWE"])).toBeNull();
  });
});
