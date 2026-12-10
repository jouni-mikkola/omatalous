export type OpsAction = "update" | "rollback" | "restart" | "doctor" | "check-update" | "logs" | "prune" | "helper-renew";

export interface OpsRequestView {
  id: string;
  action: string;
  label: string;
  status: "queued" | "running" | "ok" | "failed" | "expired" | "cancelled";
  by: string | null;
  requestedAt: string;
  /** When the helper took the request; the steps' `at` counts from it. */
  startedAt?: string | null;
  finishedAt: string | null;
  summary: string | null;
  output: string | null;
  steps: OpsStepView[];
}

/** `at`: seconds since the helper took the request, absent where the host did not say. */
interface OpsStepView {
  n: number;
  m: number;
  text: string;
  at?: number;
}

export interface DoctorItem {
  id: string;
  level: "ok" | "warn" | "error";
  title: string;
  detail: string;
  hint: string;
}

export interface OpsSnapshot {
  version?: string;
  build?: string;
  commit?: string;
  update_available?: boolean;
  /** The newest release the helper saw, when it said (release mode). */
  latest_version?: string;
  behind_commits?: { hash: string; subject: string }[];
  checked_at?: string;
  can_rollback?: boolean;
  schema_changed?: boolean;
  mode?: string;
  port?: number;
  address?: string;
  /** `source` and `private`: the install follows a branch. The page shows the channel and cannot change it. */
  channel?: "source" | "release" | "private";
  doctor?: { at: string; items: DoctorItem[] };
  /** The system check ran under another version than the one running now. */
  doctor_stale?: boolean;
}

export interface HelperInfo {
  status: "ok" | "slow" | "off";
  reason: "never" | "stale" | null;
  seenAt: string | null;
  version: string | null;
  outdated: boolean;
  /** The helper knows logs, prune and helper-renew. */
  tools: boolean;
  /** The helper waits for the app's wake and starts a request within seconds. */
  wakes: boolean;
  enableCommand: string;
  /** The install is the Windows one: its helper comes with the app, and has no system check and no renewal. */
  windows?: boolean;
}

export interface OpsState {
  version: string;
  build: string;
  helper: HelperInfo;
  state: OpsSnapshot;
  requests: OpsRequestView[];
  /** How each action last ended, by action name. */
  last: Record<string, OpsRequestView>;
  active: boolean;
  readOnlyActive: boolean;
  now: string;
  /** "Install a new version at night": offered on a Windows install; `hour` is the hour of the night it happens. */
  autoUpdate?: { offered: boolean; on: boolean; hour: number };
}

export interface AuditEvent {
  id: number;
  at: string;
  username: string | null;
  ip: string | null;
  action: string;
  outcome: string;
}

/** `POST /api/ops/reset`, 200. `failed` counts bank connections the bank did not end; they run out at the bank. */
export interface ResetResult {
  ok: true;
  copy: string;
  revoked: number;
  failed: number;
  message: string;
}
