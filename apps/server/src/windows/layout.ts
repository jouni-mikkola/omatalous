/**
 * Where a Windows install keeps its files. The program folder is the administrators' (the default of Program Files),
 * the data folder is closed to ordinary users by the access lists `install.ts` sets.
 */
import { win32 } from "node:path";

// the paths of Windows whatever system builds or tests this
const { join } = win32;

/** The name of the Windows service and of its virtual account `NT SERVICE\<name>`. */
export const SERVICE_NAME = "Omatalous";
export const SERVICE_ACCOUNT = `NT SERVICE\\${SERVICE_NAME}`;
/** The service wrapper, and the XML beside it that it reads by its own name. */
export const WRAPPER_EXE = "omatalous-service.exe";
const WRAPPER_XML = "omatalous-service.xml";

export interface Layout {
  /** `C:\Program Files\Omatalous`: the wrapper, its XML and the versions. */
  root: string;
  wrapperExe: string;
  wrapperXml: string;
  /** `Omatalous.url`: the address of this install, which the Start menu and desktop shortcuts open. */
  shortcut: string;
  icon: string;
  /** `C:\ProgramData\Omatalous`: everything that is the household's. */
  dataRoot: string;
  /** The database and what the server keeps beside it. */
  data: string;
  secrets: string;
  logs: string;
  /** Downloads of the updater and its journal: the administrators' only, the service account reads neither. */
  updates: string;
  journal: string;
  /** The settings a person may change by hand: port, listen address, session length, extra host names. */
  envFile: string;
}

type Env = Record<string, string | undefined>;

export function layoutOf(env: Env): Layout {
  // ProgramW6432 is the 64-bit folder also where a 32-bit program (the installer) started this one
  const root = join(env.ProgramW6432 ?? env.ProgramFiles ?? "C:\\Program Files", "Omatalous");
  const dataRoot = join(env.ProgramData ?? "C:\\ProgramData", "Omatalous");
  return {
    root,
    wrapperExe: join(root, WRAPPER_EXE),
    wrapperXml: join(root, WRAPPER_XML),
    shortcut: join(root, "Omatalous.url"),
    icon: join(root, "omatalous.ico"),
    dataRoot,
    data: join(dataRoot, "data"),
    secrets: join(dataRoot, "secrets"),
    logs: join(dataRoot, "logs"),
    updates: join(dataRoot, "updates"),
    journal: join(dataRoot, "journal"),
    envFile: join(dataRoot, "omatalous.env"),
  };
}

/** The folder of one version: node.exe, dist, public, migrations and the wrapper it shipped with. */
export const versionDir = (layout: Layout, version: string): string => join(layout.root, "versions", version);
