/** The Tila block of Asetukset > Ylläpito: no switch for new versions (every release is offered at once), the channel line, the block with nothing to show. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpsStatus } from "../src/components/ops/OpsStatus.tsx";
import { S } from "../src/components/ops/ops-strings.ts";
import type { OpsSnapshot, OpsState } from "../src/components/ops/types.ts";
import { UpdateOffer, VersionFacts } from "../src/components/ops/UpdatePanel.tsx";

const AT = "2026-11-15T10:00:00Z";
const status = (state: OpsSnapshot) => {
  const data: OpsState = {
    version: "0.10.0", build: "abc1234", helper: { status: "ok", reason: null, seenAt: AT, version: "2", outdated: false, tools: true, wakes: true, enableCommand: "" },
    state, requests: [], last: {}, active: false, readOnlyActive: false, now: AT,
  };
  return renderToStaticMarkup(createElement(OpsStatus, { data, disabled: false, needsHelper: false, onCheck: () => {}, onRollback: () => {} }));
};
const offer = (state: OpsSnapshot) => renderToStaticMarkup(createElement(UpdateOffer, { state, disabled: false, onUpdate: () => {} }));
const panel = (state: OpsSnapshot) => status(state) + offer(state);

describe("the block has no switch for new versions", () => {
  it("shows none, whatever an older helper reports about its old setting", () => {
    for (const state of [{ channel: "release" }, { prerelease: "yes", channel: "release" }, { prerelease: "no" }, { channel: "source" }] as OpsSnapshot[]) {
      const html = panel(state);
      expect(html, JSON.stringify(state)).not.toContain('role="switch"');
      expect(html, JSON.stringify(state)).not.toContain("Tarjoa uudet versiot heti");
    }
    expect(Object.keys(S)).not.toContain("prerelease");
  });
});

describe("the update channel", () => {
  const facts = (state: OpsSnapshot) => renderToStaticMarkup(createElement(VersionFacts, { state }));
  it("is shown read-only in the technical details as the helper reports it, and not before", () => {
    expect(facts({ channel: "private" })).toContain("Päivityskanava: yksityinen kehitysversio");
    expect(facts({ channel: "release" })).toContain("Päivityskanava: julkinen");
    expect(facts({ channel: "private" })).not.toMatch(/<(input|select|button)[^>]*(channel|kanava)/i);
    expect(facts({})).toBe("");
    expect(panel({ channel: "private" })).not.toContain("Päivityskanava");
  });
});

describe("Tila with nothing to show", () => {
  const bare = {} as OpsSnapshot;
  it("has the version and the helper, no offer, no dash and no check line", () => {
    const html = panel(bare);
    expect(html).toContain("<h2>Tila</h2>");
    expect(html).toContain("0.10.0");
    expect(html).not.toContain("–");
    expect(html).not.toContain("ajan tasalla");
    expect(html).not.toContain("Viimeisin tarkistus");
    expect(offer(bare)).toBe("");
  });
  it("says up to date once there is a check, and offers an update or a rollback", () => {
    expect(panel({ checked_at: "2026-03-01T10:00:00.000Z" } as OpsSnapshot)).toContain(", ajan tasalla");
    expect(offer({ update_available: true } as OpsSnapshot)).toContain('class="form-row"');
    expect(status({ can_rollback: true } as OpsSnapshot)).toContain("Palauta edellinen versio");
    expect(status(bare)).not.toContain("Palauta edellinen versio");
  });
  it("names the new version when the helper has said which it is", () => {
    expect(offer({ update_available: true, latest_version: "0.59.0" } as OpsSnapshot)).toContain("Uusi versio 0.59.0 saatavilla");
    expect(offer({ update_available: true } as OpsSnapshot)).toContain("Uusi versio saatavilla");
  });
  it("the update dialog names the version to install", () => {
    expect(S.updateTo("0.59.0")).toBe("Päivitämme versioon 0.59.0.");
    // the version not known: no line, the dialog keeps its old text
    expect(S.updateTo(undefined)).toBeNull();
    expect(S.updateTo("")).toBeNull();
  });
});
