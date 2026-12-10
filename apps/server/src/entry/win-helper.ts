/**
 * The helper of a Windows install, bundled as `dist/win-helper.js` and run elevated by the shipped node.exe:
 *
 *   node.exe dist\win-helper.js install [--lan]      (this version: files, service, access lists, start; --lan opens it to the home network)
 *   node.exe dist\win-helper.js setup-link           (the address to open, with the first admin's one-time code while no user exists)
 *   node.exe dist\win-helper.js uninstall [--purge]  (the service away; --purge removes the household's data too)
 *   node.exe dist\win-helper.js check-update         (is a later release out; changes nothing)
 *   node.exe dist\win-helper.js update               (the latest release in place of this version, see windows/update.ts; exit code 3: its migrations failed on a copy and nothing changed)
 *   node.exe dist\win-helper.js rollback             (back to the version before the last update)
 *   node.exe dist\win-helper.js tick                 (what the scheduled task runs once a minute: takes one request of the app's maintenance page and carries it out, see windows/tick.ts)
 *   node.exe dist\win-helper.js self-test            (does this helper start and does the app answer it; asked before the task is moved to a new version's helper)
 *   node dist/win-helper.js verify FILE BUNDLE REVISION (is FILE signed by this project's release workflow in a run on the commit REVISION)
 *
 * It takes no other word and reads nothing from the database. `verify` runs on any system: the release workflow asks it
 * about the files it has just signed, so a signature an install would refuse stops the release.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installService, printSetupLink, uninstallService } from "../windows/install.ts";
import { fetchTrustedRoot, verifyReleaseFile } from "../windows/release-signature.ts";
import { selfTest, tick } from "../windows/tick.ts";
import { checkUpdate, type Outcome, runRollback, runUpdate } from "../windows/update.ts";

const USAGE = "usage: win-helper install [--lan] | setup-link | uninstall [--purge] | check-update | update | rollback | tick | self-test | verify FILE BUNDLE REVISION";

/** Runs an action of the updater: its log lines as they come, then the sentence it ended with. */
async function act(action: (env: NodeJS.ProcessEnv, say: (line: string) => void) => Promise<Outcome>): Promise<number> {
  const { code, summary } = await action(process.env, (line) => console.log(line));
  console.log(summary);
  return code;
}

/** Exit code 0 and one line when the signature holds, 1 and the reason when it does not. */
async function verify(file: string, bundle: string, commit: string): Promise<number> {
  // a folder of this run alone: what Sigstore's root is fetched into is trusted on the next read
  const cache = mkdtempSync(join(tmpdir(), "omatalous-sigstore-"));
  try {
    const root = await fetchTrustedRoot(cache).catch((err: Error) => {
      throw new Error(`Sigstore's trusted root could not be fetched: ${err.message}`);
    });
    const signer = verifyReleaseFile(readFileSync(file), readFileSync(bundle, "utf8"), commit, root);
    console.log(`${file} is signed by ${signer} on revision ${commit}`);
    return 0;
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
}

async function main(args: string[]): Promise<number> {
  if (args[0] === "verify" && args.length === 4) return verify(args[1] ?? "", args[2] ?? "", args[3] ?? "");
  if (process.platform !== "win32") {
    console.error("This helper runs on Windows only.");
    return 2;
  }
  const [command, ...rest] = args;
  // the payload is the folder above dist/, where this file is
  const payload = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  if (command === "install" && rest.every((word) => word === "--lan")) return installService(payload, rest.length > 0);
  if (command === "setup-link" && rest.length === 0) return printSetupLink(payload);
  if (command === "uninstall" && rest.every((word) => word === "--purge")) return uninstallService(rest.length > 0);
  if (command === "check-update" && rest.length === 0) return act(checkUpdate);
  if (command === "update" && rest.length === 0) return act(runUpdate);
  if (command === "rollback" && rest.length === 0) return act(runRollback);
  if (command === "tick" && rest.length === 0) return tick(process.env);
  if (command === "self-test" && rest.length === 0) return selfTest(process.env);
  console.error(USAGE);
  return 2;
}

process.exit(
  await main(process.argv.slice(2)).catch((err: Error) => {
    console.error(err.message);
    return 1;
  }),
);
