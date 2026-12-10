/**
 * The helper of a Windows install, bundled as `dist/win-helper.js` and run elevated by the shipped node.exe:
 *
 *   node.exe dist\win-helper.js install              (this version: files, service, access lists, start)
 *   node.exe dist\win-helper.js uninstall [--purge]  (the service away; --purge removes the household's data too)
 *
 * It takes no other word and reads nothing from the database.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installService, uninstallService } from "../windows/install.ts";

const USAGE = "usage: win-helper install | uninstall [--purge]";

async function main(args: string[]): Promise<number> {
  if (process.platform !== "win32") {
    console.error("This helper runs on Windows only.");
    return 2;
  }
  const [command, ...rest] = args;
  // the payload is the folder above dist/, where this file is
  if (command === "install" && rest.length === 0) return installService(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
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
