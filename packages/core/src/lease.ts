/**
 * A lease the household told of: a series paid for the use of something (glasses, a car) that is no debt. The answer is
 * the mark `in_use` on `question:lease:<end month or open>:<series key>`; the end month is the last month a bill comes.
 * A series with the mark is never proposed as a loan, its rows are `leasing` (`applyLeases`) and its bills stop after
 * the end month (`loanChargeEnds`).
 */
import { monthEnd } from "./dates.ts";
import { parseSeriesId } from "./series-id.ts";
import type { UserMark } from "./types.ts";

const LEASE = "question:lease:";
const LEASE_SUBJECT = /^question:lease:(\d{4}-(?:0[1-9]|1[0-2])|open):(.+)$/u;

export interface Lease {
  key: string;
  /** The last month of its bills, `YYYY-MM`, or null while the lease runs on. */
  endMonth: string | null;
}

export const leaseSubject = (key: string, endMonth: string | null): string => `${LEASE}${endMonth ?? "open"}:${key}`;

/** The key and end month a lease subject names, or null for any other subject and for a key no series has. */
export function parseLeaseSubject(subject: string): Lease | null {
  const [, month, key] = LEASE_SUBJECT.exec(subject) ?? [];
  if (month === undefined || key === undefined || !parseSeriesId(key)?.accountId) return null;
  return { key, endMonth: month === "open" ? null : month };
}

/** The leases among the marks. */
export const leasesOf = (marks: readonly Pick<UserMark, "subject" | "mark">[]): Lease[] => marks.flatMap((m) => (m.mark === "in_use" ? (parseLeaseSubject(m.subject) ?? []) : []));

/** The last day of a lease's last month. */
export const leaseLastDay = monthEnd;
