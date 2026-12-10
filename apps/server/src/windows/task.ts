/**
 * The scheduled task that runs the helper's `tick` once a minute as SYSTEM, from the start of Windows on: the Windows
 * side of the maintenance channel (tick.ts). The task names the helper of one version folder. An update moves it to the
 * new version only after that version's helper has answered its self-test, so a helper that does not work never
 * replaces one that does.
 *
 * The task is made from XML, as `schtasks.exe` alone cannot say that it also runs on battery power.
 */
import { rmSync, writeFileSync } from "node:fs";
import { win32 } from "node:path";
import { type Layout, versionDir } from "./layout.ts";
import { type Env, run, system32 } from "./service.ts";

const { join } = win32;

const TASK_NAME = "Omatalous maintenance";
/** SYSTEM by its fixed id: the name differs by the language of Windows. */
const SYSTEM_SID = "S-1-5-18";

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

const xml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The task of one version: every minute for ever and from each start of Windows, one run at a time (a run that takes
 * long, an update, is not joined by a second one), also on battery, at most two hours.
 */
export function taskXml(layout: Layout, version: string): string {
  const dir = versionDir(layout, version);
  const every = "<Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>";
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    "  <RegistrationInfo><Description>Omatalous: carries out what an admin asks for in the app's maintenance settings (update, restart).</Description></RegistrationInfo>",
    "  <Triggers>",
    `    <TimeTrigger>${every}<StartBoundary>2020-01-01T00:00:00</StartBoundary><Enabled>true</Enabled></TimeTrigger>`,
    `    <BootTrigger>${every}<Enabled>true</Enabled></BootTrigger>`,
    "  </Triggers>",
    `  <Principals><Principal id="Author"><UserId>${SYSTEM_SID}</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>`,
    "  <Settings>",
    "    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
    "    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>",
    "    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>",
    "    <StartWhenAvailable>true</StartWhenAvailable>",
    "    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>",
    "    <Enabled>true</Enabled>",
    "    <Hidden>true</Hidden>",
    "  </Settings>",
    '  <Actions Context="Author">',
    `    <Exec><Command>${xml(join(dir, "node.exe"))}</Command><Arguments>"${xml(join(dir, "dist", "win-helper.js"))}" tick</Arguments><WorkingDirectory>${xml(dir)}</WorkingDirectory></Exec>`,
    "  </Actions>",
    "</Task>",
    "",
  ].join("\r\n");
}

/** Makes the task, or moves it to the helper of `version`. */
export function registerTask(env: Env, layout: Layout, version: string): void {
  const file = join(layout.journal, "task.xml");
  // UTF-16 with its mark, as the first line of the XML says
  writeFileSync(file, `${BYTE_ORDER_MARK}${taskXml(layout, version)}`, "utf16le");
  try {
    run(system32(env, "schtasks.exe"), ["/Create", "/TN", TASK_NAME, "/XML", file, "/F"]);
    // a task that was switched off stays so when it is replaced
    run(system32(env, "schtasks.exe"), ["/Change", "/TN", TASK_NAME, "/ENABLE"]);
  } finally {
    rmSync(file, { force: true });
  }
}

/**
 * Ends a run of the task that is under way and removes the task. Nothing to do when there is none. A run that was ended
 * gets two seconds to let go of its files.
 */
export async function removeTask(env: Env): Promise<void> {
  // 1: no such task
  const ended = run(system32(env, "schtasks.exe"), ["/End", "/TN", TASK_NAME], [1]).code === 0;
  run(system32(env, "schtasks.exe"), ["/Delete", "/TN", TASK_NAME, "/F"], [1]);
  if (ended) await new Promise<void>((done) => setTimeout(done, 2000));
}
