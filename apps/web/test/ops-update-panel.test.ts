/**
 * Asetukset > Palvelin ja ylläpito: the Versio card never calls an install up to date while commits wait for it, and the
 * system check says when it ran under another version.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DoctorList } from "../src/components/ops/DoctorList.tsx";
import { ToolsPanel } from "../src/components/ops/ToolsPanel.tsx";
import { OpsStatus } from "../src/components/ops/OpsStatus.tsx";
import type { OpsRequestView, OpsSnapshot, OpsState } from "../src/components/ops/types.ts";
import { UpdateOffer } from "../src/components/ops/UpdatePanel.tsx";

const AT = "2026-11-15T10:00:00Z";
const data = (state: OpsSnapshot, last: OpsState["last"] = {}): OpsState => ({
  version: "1.4.0", build: "abc1234", helper: { status: "ok", reason: null, seenAt: AT, version: "2", outdated: false, tools: true, wakes: true, enableCommand: "" },
  state, requests: [], last, active: false, readOnlyActive: false, now: AT,
});
const status = (state: OpsSnapshot, last: OpsState["last"] = {}) =>
  renderToStaticMarkup(createElement(OpsStatus, { data: data(state, last), disabled: false, needsHelper: false, onCheck: () => {}, onRollback: () => {} }));
const panel = (state: OpsSnapshot) => status(state) + renderToStaticMarkup(createElement(UpdateOffer, { state, disabled: false, onUpdate: () => {} }));

const commits = [{ hash: "abc1234", subject: "Fix a figure" }];

describe("Versio: up to date only when nothing waits", () => {
  it("says up to date when the check found nothing", () => {
    expect(panel({ update_available: false, checked_at: AT })).toContain("1.4.0</span>, ajan tasalla");
  });

  it("names the new version in the Versio row", () => {
    expect(status({ update_available: true, latest_version: "1.5.0", checked_at: AT })).toContain("1.4.0</span>, uusi versio 1.5.0");
  });

  it("takes the last check from the helper's check time, not from the last request of the page", () => {
    const ran: OpsRequestView = { id: "a", action: "check-update", label: "Tarkistus", status: "ok", by: null, requestedAt: "2026-11-01T10:00:00Z", finishedAt: "2026-11-01T10:00:00Z", summary: null, output: null, steps: [] };
    const html = status({ checked_at: "2026-11-30T10:00:00Z" }, { "check-update": ran });
    expect(html).toContain("Viimeisin tarkistus");
    expect(html).toContain("30.11.");
    expect(html).not.toContain("1.11.");
  });

  it("shows the last update, and no colour for one that went well", () => {
    const ran: OpsRequestView = { id: "b", action: "update", label: "Päivitys", status: "ok", by: null, requestedAt: AT, finishedAt: AT, summary: "Päivitetty: 1.3.0 → 1.4.0.", output: null, steps: [] };
    const back: OpsRequestView = { ...ran, id: "c", action: "rollback", label: "Palautus", summary: "Palautettu." };
    const html = status({}, { update: ran, rollback: back });
    expect(html).toContain("Viimeisin päivitys");
    expect(html).toContain("Palautus");
    expect(html).toContain("onnistui");
    expect(html).not.toContain('class="bad"');
    expect(html).toContain("Palvelin toimii");
  });

  it("says the server needs attention on a failed check, and gives way to the helper's own notice", () => {
    const failed = { at: AT, items: [{ id: "db", level: "error" as const, title: "Tietokanta", detail: "", hint: "" }] };
    expect(status({ doctor: failed })).toContain("Palvelin tarvitsee huomiota");
    const html = renderToStaticMarkup(createElement(OpsStatus, { data: { ...data({}), helper: { ...data({}).helper, outdated: true } }, disabled: false, needsHelper: false, onCheck: () => {}, onRollback: () => {} }));
    expect(html).not.toContain("Palvelin toimii");
  });

  it("offers the update and lists the commits when update_available is true", () => {
    const html = panel({ update_available: true, behind_commits: commits, checked_at: "2026-11-15T10:00:00Z" });
    expect(html).toContain("Uusi versio saatavilla");
    expect(html).toContain("Fix a figure");
    expect(html).not.toContain("ajan tasalla");
  });

  it("never says up to date while commits wait, whatever update_available says", () => {
    const html = panel({ update_available: false, behind_commits: commits, checked_at: "2026-11-15T10:00:00Z" });
    expect(html).not.toContain("ajan tasalla");
    expect(html).toContain("Fix a figure");
  });
});

describe("Tila: a system check from before an update", () => {
  const doctor = { at: "2026-11-14T10:00:00Z", items: [] };
  const list = (stale: boolean) => renderToStaticMarkup(createElement(DoctorList, { doctor, stale }));

  it("says the results are old and asks for a new run", () => {
    expect(list(true)).toContain("Tulokset ovat ajalta ennen päivitystä. Aja tarkistus uudelleen.");
  });

  it("says nothing of it for a current result", () => {
    expect(list(false)).not.toContain("ennen päivitystä");
  });

  it("draws nothing before the first run", () => {
    expect(renderToStaticMarkup(createElement(DoctorList, { doctor: undefined }))).toBe("");
  });
});

describe("Huolto: the servicing actions as one list", () => {
  const ran: OpsRequestView = { id: "a", action: "logs", label: "Lokit", status: "ok", by: null, requestedAt: "2026-11-15T10:00:00Z", finishedAt: "2026-11-15T10:00:00Z", summary: null, output: null, steps: [] };
  const tools = (last: Record<string, OpsRequestView>) =>
    renderToStaticMarkup(createElement(ToolsPanel, { disabled: false, readDisabled: false, supported: true, enableCommand: "", last, onDoctor: () => {}, onLogs: () => {}, onPrune: () => {}, onRenew: () => {}, onRestart: () => {} }));

  it("has the status, logs, clean-up, renewal and restart as five list items", () => {
    expect(tools({}).match(/<li>/g)).toHaveLength(5);
  });

  it("never says that an action has not run, and tells only the one that ran", () => {
    expect(tools({})).not.toContain("Ei ajettu");
    const html = tools({ logs: ran });
    expect(html).not.toContain("Ei ajettu");
    expect(html.match(/Viimeksi/g)).toHaveLength(1);
  });
});
