/**
 * The two files a Windows install is configured by: the XML the service wrapper (WinSW) reads, and the settings file a
 * person may change by hand. Text in, text out: `install.ts` writes them.
 */
import { win32 } from "node:path";
import { type Layout, SERVICE_NAME } from "./layout.ts";

const { join } = win32;

const xml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The wrapper's configuration for one version folder. Stop is Ctrl+C with 20 s to finish (the server takes 8 at most), a
 * process that dies is started again after 5 s, and the log files roll at 10 MB with five kept.
 */
export function serviceXml(layout: Layout, dir: string): string {
  const env = (name: string, value: string) => `  <env name="${name}" value="${xml(value)}" />`;
  return [
    "<service>",
    `  <id>${SERVICE_NAME}</id>`,
    `  <name>${SERVICE_NAME}</name>`,
    "  <description>Omatalous: the household's finances in the browser of this computer.</description>",
    `  <executable>${xml(join(dir, "node.exe"))}</executable>`,
    `  <arguments>--disable-warning=ExperimentalWarning "--env-file-if-exists=${xml(layout.envFile)}" "${xml(join(dir, "dist", "node.js"))}"</arguments>`,
    `  <workingdirectory>${xml(dir)}</workingdirectory>`,
    env("NODE_ENV", "production"),
    env("DATA_DIR", layout.data),
    env("APP_SECRET_FILE", join(layout.secrets, "app_secret")),
    "  <startmode>Automatic</startmode>",
    "  <stoptimeout>20 sec</stoptimeout>",
    '  <onfailure action="restart" delay="5 sec" />',
    '  <onfailure action="restart" delay="30 sec" />',
    '  <onfailure action="restart" delay="5 min" />',
    "  <resetfailure>1 hour</resetfailure>",
    `  <logpath>${xml(layout.logs)}</logpath>`,
    '  <log mode="roll-by-size">',
    "    <sizeThreshold>10240</sizeThreshold>",
    "    <keepFiles>5</keepFiles>",
    "  </log>",
    "</service>",
    "",
  ].join("\r\n");
}

/** The `KEY=value` lines of a settings file; comments and anything else are left out. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!.trim();
  }
  return out;
}

/** The settings file with `key` set to `value`: its line is replaced where it stands, or added at the end. Every other line stays as it is. */
export function withEnvValue(text: string, key: string, value: string): string {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => line.trim().startsWith(`${key}=`));
  if (at >= 0) lines[at] = `${key}=${value}`;
  else lines.splice(lines[lines.length - 1] === "" ? lines.length - 1 : lines.length, 0, `${key}=${value}`);
  return lines.join("\n");
}

/** The names another device at home may open this computer by: its own name, and that name as a home router gives it. */
export function ownHostNames(hostname: string): string[] {
  const name = hostname.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(name) ? [name, `${name}.local`, `${name}.lan`] : [];
}

/**
 * The settings file of a new install. The server listens on this computer only, a sign-in lasts a year of use, and the
 * computer's own names are allowed for the day the listen address is opened to the home network.
 */
export function newEnvFile(port: number, hostname: string): string {
  const names = ownHostNames(hostname);
  return [
    "# Omatalous settings. Restart the Omatalous service after a change.",
    `PORT=${port}`,
    "# 127.0.0.1 = this computer only. 0.0.0.0 = also other devices of the home network (needs a firewall rule).",
    "HOST=127.0.0.1",
    `APP_BASE_URL=http://localhost:${port}`,
    "# Days a sign-in lasts without use (1 to 365).",
    "SESSION_DAYS=365",
    "TZ=Europe/Helsinki",
    "# Other names the page may be opened by, comma separated.",
    `ALLOWED_HOSTS=${names.join(",")}`,
    "",
  ].join("\n");
}
