import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/platform/config.ts";
import { layoutOf, versionDir } from "../src/windows/layout.ts";
import { newEnvFile, ownHostNames, parseEnvFile, serviceXml, withEnvValue } from "../src/windows/service-config.ts";

const layout = layoutOf({ ProgramFiles: "C:\\Program Files", ProgramData: "C:\\ProgramData" });

describe("the files of a Windows install", () => {
  it("the wrapper's XML starts the version's own node.exe on its bundle, with the data outside Program Files", () => {
    const text = serviceXml(layout, versionDir(layout, "1.2.3"));
    expect(text).toContain("<executable>C:\\Program Files\\Omatalous\\versions\\1.2.3\\node.exe</executable>");
    expect(text).toContain('"--env-file-if-exists=C:\\ProgramData\\Omatalous\\omatalous.env" "C:\\Program Files\\Omatalous\\versions\\1.2.3\\dist\\node.js"');
    expect(text).toContain('<env name="DATA_DIR" value="C:\\ProgramData\\Omatalous\\data" />');
    expect(text).toContain('<env name="APP_SECRET_FILE" value="C:\\ProgramData\\Omatalous\\secrets\\app_secret" />');
    expect(text).toContain("<logpath>C:\\ProgramData\\Omatalous\\logs</logpath>");
    // a folder name with a character of XML does not break the file
    expect(serviceXml(layoutOf({ ProgramFiles: "C:\\A&B" }), "C:\\A&B\\v")).toContain("<executable>C:\\A&amp;B\\v\\node.exe</executable>");
  });

  it("the settings file of a new install is one the server reads: this computer only, a year's sign-in, the computer's names", () => {
    const env = parseEnvFile(newEnvFile(8081, "Olohuone-PC"));
    expect(env).toEqual({ PORT: "8081", HOST: "127.0.0.1", APP_BASE_URL: "http://localhost:8081", SESSION_DAYS: "365", TZ: "Europe/Helsinki", ALLOWED_HOSTS: "olohuone-pc,olohuone-pc.local,olohuone-pc.lan" });
    const config = loadConfig({ ...env, APP_SECRET: "test-secret-that-is-long-enough-0123456789" });
    expect(config.sessionDays).toBe(365);
    expect(config.extraHosts).toEqual(["olohuone-pc", "olohuone-pc.local", "olohuone-pc.lan"]);
    expect(config.defaults.appBaseUrl).toBe("http://localhost:8081");
    // opening the home network changes the one line and keeps a person's own edits
    const opened = withEnvValue(`${newEnvFile(8081, "pc")}# mine\nSYNC_HOURS=7\n`, "HOST", "0.0.0.0");
    expect(parseEnvFile(opened)).toMatchObject({ HOST: "0.0.0.0", PORT: "8081", SYNC_HOURS: "7" });
    expect(opened).toContain("# mine\n");
    expect(withEnvValue("PORT=1\n", "HOST", "0.0.0.0")).toBe("PORT=1\nHOST=0.0.0.0\n");
    // a name that is no host name allows nothing
    expect(ownHostNames("bad name!")).toEqual([]);
  });
});
