/**
 * The request for the add-on module (docs/MODULES.md, "Access by request"): the install makes a key pair, keeps the
 * private half sealed with the app secret and shows the request text, which holds only the public half. Whoever
 * approves it lists that key; the install then finds the wrapped release key under its own id and needs no code.
 *
 * Decision: the admin asks for the add-on with one button and sends one text; no token or password changes hands.
 */
import type { User } from "../db/rows.ts";
import { UserError } from "../platform/errors.ts";
import { SecretBox } from "../security/secretbox.ts";
import { type HouseholdKey, newHouseholdKey, parseLabel, requestText } from "../modules/grant.ts";
import type { Services } from "./context.ts";
import { recordEvent } from "./security.ts";
import type { Req } from "./ops.ts";

/** `{ keyEnc }`: the sealed key pair and label. */
export const REQUEST_KEY = "instance_module_request";
export const REQUEST_AAD = "instance:module-request";

interface Request {
  key: HouseholdKey;
  label: string | null;
}

/** The household key of a stored request, or null when there is none or this app secret does not open it. */
export async function openRequest(raw: string | null, box: SecretBox | null): Promise<Request | null> {
  if (!raw || !box) return null;
  try {
    const { keyEnc } = JSON.parse(raw) as { keyEnc?: unknown };
    if (typeof keyEnc !== "string") return null;
    const j = JSON.parse(await box.open(keyEnc, REQUEST_AAD)) as { privateKey?: unknown; publicKey?: unknown; label?: unknown };
    if (typeof j.privateKey !== "string" || typeof j.publicKey !== "string") return null;
    return { key: { privateKey: j.privateKey, publicKey: j.publicKey }, label: typeof j.label === "string" ? j.label : null };
  } catch {
    return null;
  }
}

export const hasRequest = async (s: Services): Promise<boolean> => (await s.settings.get(REQUEST_KEY)) !== null;

/** The text to send for approval, or null when none was asked for. */
export async function requestTextOf(s: Services): Promise<string | null> {
  const r = await openRequest(await s.settings.get(REQUEST_KEY), await s.secretBox());
  return r && requestText(r.key.publicKey, r.label ?? undefined);
}

/** Makes the key pair once. A second press shows the same request. */
export async function makeRequest(s: Services, user: User, o: { label?: unknown }, req: Req): Promise<void> {
  if ((await s.settings.get("instance_module")) !== null) throw new UserError("Lisäosan koodi on jo tallennettu. Poista se ensin.");
  if (await hasRequest(s)) return;
  const label = parseLabel(o.label);
  if (label === undefined) throw new UserError("Nimi saa olla enintään 40 kirjainta tai numeroa.");
  const box = await s.secretBox();
  if (!box) throw new UserError("Palvelimen salausavain puuttuu. Ylläpitäjä löytää syyn palvelimen lokista.");
  const key = newHouseholdKey();
  await s.settings.set(REQUEST_KEY, JSON.stringify({ keyEnc: await box.seal(JSON.stringify({ ...key, label }), REQUEST_AAD) }));
  await recordEvent(s, { kind: "module_requested", userId: user.id, ip: req.ip, userAgent: req.userAgent ?? null });
}
