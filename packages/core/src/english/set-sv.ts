/** The English table of set-sv; the Finnish one it must match is in ../messages-set-sv.ts. */
import type { FI_SET_SV } from "../messages-set-sv.ts";

export const EN_SET_SV: Record<keyof typeof FI_SET_SV, string> = {
  "set.sv.server": "Server",
  "set.sv.save": "Save",
  "set.sv.software": "About the software",
  "set.sv.other_names": "The app also opens by these names: {names}.",
  "set.sv.add_name": "The app opens by its address, by the name localhost and by an IP address. Add another name to the <code>ALLOWED_HOSTS</code> line of the settings file <code>.env</code>, separated by a comma, and restart the app.",
  "set.sv.add_name_windows": "The app opens by its address, by the name localhost and by an IP address. Add another name to the <code>ALLOWED_HOSTS</code> line of the file <code>C:\\ProgramData\\Omatalous\\omatalous.env</code>, separated by a comma, and restart the computer.",
};
