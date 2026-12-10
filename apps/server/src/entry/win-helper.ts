/**
 * The helper of a Windows install, bundled as `dist/win-helper.js` and run elevated by the shipped node.exe:
 *
 *   node.exe dist\win-helper.js install [--lan]      (this version: files, service, access lists, start; --lan opens it to the home network)
 *   node.exe dist\win-helper.js setup-link           (the address to open, with the first admin's one-time code while no user exists)
 *   node.exe dist\win-helper.js uninstall [--purge]  (the service away; --purge removes the household's data too)
 *
 * It takes no other word and reads nothing from the database.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installService, printSetupLink, uninstallService } from "../windows/install.ts";

const USAGE = "usage: win-helper install [--lan] | setup-link | uninstall [--purge]";

async function main(args: string[]): Promise<number> {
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
  console.error(USAGE);
  return 2;
}

process.exit(
  await main(process.argv.slice(2)).catch((err: Error) => {
    console.error(err.message);
    return 1;
  }),
);
