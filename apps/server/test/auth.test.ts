import { describe, expect, it } from "vitest";
import { NOW, SETUP_CODE, setupApp } from "./helpers.ts";

describe("first-run setup", () => {
  it("creates the first admin only with the setup code, and only once", async () => {
    const { client } = await setupApp();
    const other = client();
    expect((await other.call("GET", "/api/auth/state")).body).toMatchObject({ needsSetup: false, user: null, timezone: "Europe/Helsinki" });
    const again = await other.call("POST", "/api/auth/setup", { code: SETUP_CODE, username: "hyokkaaja", displayName: "x", password: "pitka-salasana-123" });
    expect(again.status).toBe(400);
  });

  it("rejects a wrong setup code", async () => {
    const { openDatabase } = await import("../src/db/open.ts");
    const { createApp } = await import("../src/app.ts");
    const { loadConfig } = await import("../src/platform/config.ts");
    const { db } = await openDatabase(":memory:");
    const app = createApp({ db, config: loadConfig({ SETUP_CODE: "oikea-asennuskoodi", PASSWORD_MEMORY_KIB: "8", PASSWORD_PASSES: "1" }) });
    const res = await app.request("http://localhost:8080/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
      body: JSON.stringify({ code: "vaara-asennuskoodi", username: "aino", displayName: "Aino", password: "aino-salasana-123" }),
    });
    expect(res.status).toBe(400);
    expect(await app.services.users.count()).toBe(0);
  });
});

describe("sessions and login", () => {
  it("requires a session for the API but not for health", async () => {
    const { client, admin } = await setupApp();
    const anonymous = client();
    expect((await anonymous.call("GET", "/api/meta")).status).toBe(401);
    expect((await anonymous.call("GET", "/api/health")).status).toBe(200);
    expect((await admin.call("GET", "/api/meta")).status).toBe(200);
  });

  it("answers 421 to a Host that is not the configured address, localhost or an IP address", async () => {
    const { client } = await setupApp();
    const call = (host: string) => client().call("POST", "/api/auth/login", { username: "aino", password: "x" }, { Host: host });
    expect((await call("evil.example")).status).toBe(421);
    expect((await call("evil.example:8080")).status).toBe(421);
    for (const ok of ["localhost:8080", "192.168.1.5:8080", "[::1]:8080"]) expect((await call(ok)).status, ok).not.toBe(421);
    expect((await client().call("GET", "/api/health", undefined, { Host: "evil.example" })).status).toBe(200);

    // a name of ALLOWED_HOSTS is this server's too
    const named = await setupApp({ ALLOWED_HOSTS: "Olohuone, olohuone.local" });
    const byName = (host: string) => named.client().call("POST", "/api/auth/login", { username: "aino", password: "x" }, { Host: host });
    expect((await byName("olohuone:8080")).status).not.toBe(421);
    expect((await byName("OLOHUONE.local:8080")).status).not.toBe(421);
    expect((await byName("olohuone.lan:8080")).status).toBe(421);
    // and Asetukset > Palvelin lists those names to the admin
    const admin = named.client();
    expect((await admin.call("POST", "/api/auth/login", { username: "aino", password: "aino-salasana-123" })).status).toBe(200);
    expect(((await admin.call("GET", "/api/admin/instance")).body as { otherNames: string[] }).otherNames).toEqual(["olohuone", "olohuone.local"]);
  });

  it("sets an HttpOnly, SameSite=Lax session cookie and logs out", async () => {
    const { client } = await setupApp();
    const c = client();
    const r = await c.call("POST", "/api/auth/login", { username: "aino", password: "aino-salasana-123" });
    expect(r.status).toBe(200);
    expect(r.res.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(r.res.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
    expect(r.body.user).not.toHaveProperty("passwordHash");
    await c.call("POST", "/api/auth/logout");
    expect((await c.call("GET", "/api/meta")).status).toBe(401);
  });

  it("rejects wrong passwords and rate-limits guessing", async () => {
    const { client } = await setupApp();
    const c = client();
    for (let i = 0; i < 10; i++) expect((await c.call("POST", "/api/auth/login", { username: "aino", password: `vaara-${i}` })).status).toBe(401);
    const blocked = await c.call("POST", "/api/auth/login", { username: "aino", password: "aino-salasana-123" });
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toBeTruthy();
  });

  it("one member's wrong passwords do not lock out another member at the same address", async () => {
    const { client, member } = await setupApp();
    await member("eero");
    await member("maija");
    const c = client(); // every test client comes from the same address
    for (let i = 0; i < 10; i++) expect((await c.call("POST", "/api/auth/login", { username: "eero", password: `vaara-${i}` })).status).toBe(401);
    expect((await c.call("POST", "/api/auth/login", { username: "EERO", password: "eero-uusi-salasana" })).status).toBe(429);
    expect((await c.call("POST", "/api/auth/login", { username: "maija", password: "maija-uusi-salasana" })).status).toBe(200);
  });

  it("a correct password clears the user name's failures", async () => {
    const { client } = await setupApp();
    const c = client();
    const login = (password: string) => c.call("POST", "/api/auth/login", { username: "aino", password });
    for (let i = 0; i < 9; i++) await login(`vaara-${i}`);
    expect((await login("aino-salasana-123")).status).toBe(200);
    for (let i = 0; i < 9; i++) expect((await login(`vaara-${i}`)).status).toBe(401);
    expect((await login("aino-salasana-123")).status).toBe(200);
  });

  it("blocks an address after 50 failures, whatever the user names", async () => {
    const { client } = await setupApp();
    const c = client();
    // a wrong password for a real user, and junk that is refused before any hashing (an unknown
    // name is checked against a full-strength dummy hash, too slow for 50 rounds here)
    for (let i = 0; i < 5; i++) expect((await c.call("POST", "/api/auth/login", { username: "aino", password: `vaara-${i}` })).status).toBe(401);
    for (let i = 0; i < 45; i++) expect((await c.call("POST", "/api/auth/login", { username: `${"x".repeat(65)}${i}`, password: "x" })).status).toBe(401);
    const blocked = await c.call("POST", "/api/auth/login", { username: "aino", password: "aino-salasana-123" });
    expect(blocked.status).toBe(429);
    expect(blocked.res.headers.get("retry-after")).toBeTruthy();
  });

  it("blocks state-changing requests without the CSRF header or from another origin", async () => {
    const { admin } = await setupApp();
    expect((await admin.call("POST", "/api/demo", undefined, { "X-Requested-With": "" })).status).toBe(403);
    expect((await admin.call("POST", "/api/demo", undefined, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await admin.call("POST", "/api/demo")).status).toBe(200);
  });

  it("sends security headers", async () => {
    const { admin } = await setupApp();
    const r = await admin.call("GET", "/api/meta");
    // the whole policy, so a source added later (a CDN, blob:, 'unsafe-eval') fails here; 'wasm-unsafe-eval' is the loan reader's
    expect(r.res.headers.get("content-security-policy")).toBe(
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
    );
    expect(r.res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(r.res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("household members", () => {
  it("forces a temporary password to be changed before anything else", async () => {
    const { admin, client } = await setupApp();
    const created = await admin.call("POST", "/api/users", { username: "eero", displayName: "Eero" });
    expect(created.status).toBe(201);
    const eero = client();
    await eero.call("POST", "/api/auth/login", { username: "eero", password: created.body.temporaryPassword });
    const blocked = await eero.call("GET", "/api/meta");
    expect(blocked).toMatchObject({ status: 403, body: { code: "password_change_required" } });
    expect((await eero.call("POST", "/api/auth/first-password", { next: "lyhyt" })).status).toBe(400);
    const common = await eero.call("POST", "/api/auth/first-password", { next: "Salasana123456" });
    expect(common).toMatchObject({ status: 400, body: { error: expect.stringContaining("liian yleinen") } });
    expect((await eero.call("POST", "/api/auth/first-password", { next: "eeron-oma-salasana" })).status).toBe(200);
    expect((await eero.call("GET", "/api/meta")).status).toBe(200);
  });

  it("takes the first password only from the session of the temporary sign-in within 10 minutes", async () => {
    const { admin, client, db } = await setupApp();
    const created = await admin.call("POST", "/api/users", { username: "eero", displayName: "Eero" });
    const temporary = created.body.temporaryPassword;
    // a member who is not on a temporary password has no first password to set
    expect((await admin.call("POST", "/api/auth/first-password", { next: "ainon-uusi-salasana" })).status).toBe(400);
    // the old route no longer takes the temporary password
    const old = client();
    await old.call("POST", "/api/auth/login", { username: "eero", password: temporary });
    expect((await old.call("POST", "/api/auth/password", { current: temporary, next: "eeron-oma-salasana" })).status).toBe(400);
    // 9 minutes in it is still taken (the refusal is of the password, not of the age); the limit is the 10
    await db.run("UPDATE sessions SET created_at = ? WHERE user_id = ?", [new Date(NOW.getTime() - 9 * 60_000).toISOString(), created.body.user.id]);
    expect(await old.call("POST", "/api/auth/first-password", { next: temporary })).toMatchObject({ status: 400, body: { error: expect.stringContaining("sama kuin vanha") } });
    // a session older than 10 minutes is ended and refused
    await db.run("UPDATE sessions SET created_at = ? WHERE user_id = ?", [new Date(NOW.getTime() - 11 * 60_000).toISOString(), created.body.user.id]);
    const late = await old.call("POST", "/api/auth/first-password", { next: "eeron-oma-salasana" });
    expect(late).toMatchObject({ status: 400, body: { error: expect.stringContaining("10 minuuttia") } });
    expect((await old.call("GET", "/api/meta")).status).toBe(401);
    // a new sign-in works, and the change is one security event
    const fresh = client();
    await fresh.call("POST", "/api/auth/login", { username: "eero", password: temporary });
    expect((await fresh.call("POST", "/api/auth/first-password", { next: temporary })).status).toBe(400);
    expect((await fresh.call("POST", "/api/auth/first-password", { next: "eeron-oma-salasana" })).status).toBe(200);
    const events = (await admin.call("GET", "/api/security/events")).body.events as { kind: string; detail: string }[];
    expect(events.filter((e) => e.kind === "password_changed" && e.detail === "ensimmäinen salasana")).toHaveLength(1);
    expect((await fresh.call("POST", "/api/auth/first-password", { next: "eeron-toinen-salasana" })).status).toBe(400);
  });

  it("only admins manage users; the last admin cannot be removed", async () => {
    const { admin, adminId, member } = await setupApp();
    const eero = await member("eero");
    expect((await eero.call("GET", "/api/users")).status).toBe(403);
    expect((await admin.call("DELETE", `/api/users/${adminId}`)).status).toBe(400);
    expect((await admin.call("PATCH", `/api/users/${adminId}`, { role: "member" })).status).toBe(400);
    expect((await admin.call("DELETE", `/api/users/${eero.id}`)).status).toBe(200);
    expect((await eero.call("GET", "/api/meta")).status).toBe(401);
  });
});
