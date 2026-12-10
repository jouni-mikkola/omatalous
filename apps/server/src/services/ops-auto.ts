/**
 * "Install a new version at night": a setting of the Windows install, off unless an admin turns it on with their
 * password. With it on the app asks for the update itself, in that admin's name, in the night after the helper has
 * reported a newer version. The request goes the way a press on the page goes (services/ops.ts), so the helper checks
 * the release's signature, tries the database changes on a copy and takes back a version that does not answer.
 * Decision: a household computer nobody maintains stays up to date, and nothing is installed by itself unasked.
 */
import { HttpUserError, UserError } from "../platform/errors.ts";
import type { User } from "../db/rows.ts";
import type { Services } from "./context.ts";
import { checkPassword, type Req, requestUpdateByApp, updateOffer } from "./ops.ts";
import { recordEvent } from "./security.ts";

const KEY = "ops_auto_update";
const SLOT = "ops_auto_update_night";
/** The hours of the night, in the household's time zone, in which the update is asked for: 3, and 4 when the app was not running at 3. */
const NIGHT_HOURS: readonly number[] = [3, 4];
const LABEL = "Yöasennus";
/** `<version>:<n>`: how many nights the update to that version has been asked for. */
const TRIED = "ops_auto_update_tried";
const MAX_TRIES = 3;

/** The admin who turned the setting on, or null when it is off. */
async function turnedOnBy(s: Services): Promise<string | null> {
  const raw = await s.settings.get(KEY);
  if (!raw) return null;
  try {
    const by = (JSON.parse(raw) as { by?: unknown }).by;
    return typeof by === "string" && by ? by : null;
  } catch {
    return null;
  }
}

/** What the page shows: `offered` is false on an install whose helper is not the Windows one. */
export async function autoUpdateState(s: Services): Promise<{ offered: boolean; on: boolean; hour: number }> {
  const { helper } = await updateOffer(s);
  return { offered: helper.windows, on: helper.windows && (await turnedOnBy(s)) !== null, hour: NIGHT_HOURS[0]! };
}

/** `{on, password}`: turning it on asks for the password as an update does, turning it off does not. */
export async function setAutoUpdate(s: Services, user: User, input: { on?: unknown; password?: unknown }, req: Req): Promise<{ on: boolean }> {
  if (typeof input.on !== "boolean") throw new UserError("Virheellinen kenttä.");
  if (input.password !== undefined && (typeof input.password !== "string" || input.password.length > 1024)) throw new UserError("Virheellinen kenttä.");
  if (!input.on) {
    await s.settings.delete(KEY);
    await recordEvent(s, { kind: "ops_request", userId: user.id, ...req, detail: `${LABEL}: pois` });
    return { on: false };
  }
  if (!(await updateOffer(s)).helper.windows) throw new HttpUserError("Toiminto ei ole käytössä tässä asennuksessa.", 409);
  await checkPassword(s, user, (input.password as string | undefined) ?? "", req, LABEL);
  await s.settings.set(KEY, JSON.stringify({ by: user.id, at: s.now().toISOString() }));
  await recordEvent(s, { kind: "ops_request", userId: user.id, ...req, detail: `${LABEL}: käytössä` });
  return { on: true };
}

/**
 * The hourly tick's part (schedule.ts): in a night hour, once a night, asks for the update when the setting is on and
 * the helper has reported a newer version. The setting goes off with the admin who turned it on: nobody else gave
 * their password for it. True when an update was asked for.
 */
export async function autoUpdateTick(s: Services, hour: number, today: string): Promise<boolean> {
  if (!NIGHT_HOURS.includes(hour)) return false;
  const by = await turnedOnBy(s);
  if (!by) return false;
  const admin = await s.users.get(by);
  if (!admin || admin.role !== "admin") {
    await s.settings.delete(KEY);
    await recordEvent(s, { kind: "ops_request", userId: null, detail: `${LABEL}: pois (käyttöön ottanut ylläpitäjä on poistunut)` });
    return false;
  }
  const { helper, available, latest } = await updateOffer(s);
  if (!helper.windows || helper.status === "off" || !available) return false;
  // a version that did not install in three nights is left to the admin: each try may stop the app for a moment
  const tried = /^(.*):(\d)$/.exec((await s.settings.get(TRIED)) ?? "");
  const tries = tried && tried[1] === (latest ?? "") ? Number(tried[2]) : 0;
  if (tries >= MAX_TRIES) return false;
  // claimed only when there is something to install: a release the helper finds at 3:30 is installed at 4
  if (!(await s.settings.claim(SLOT, today))) return false;
  if (!(await requestUpdateByApp(s, by))) {
    // something else was under way: the next night hour asks again
    await s.settings.delete(SLOT);
    return false;
  }
  await s.settings.set(TRIED, `${latest ?? ""}:${tries + 1}`);
  // a line of its own in the event list: the request's line reads as the admin's own press
  await recordEvent(s, { kind: "ops_request", userId: by, detail: `${LABEL}: päivitys ${latest ? `versioon ${latest} ` : ""}alkoi itsestään` });
  return true;
}
