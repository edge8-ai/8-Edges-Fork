// The rules of a team member's contracts that the browser needs too (T1.107):
// what a contract row is, and its status, which is worked out from its dates
// and never stored. The server side (storing, reading, signing links) is
// ./contracts.ts.

/** One contract as the profile card shows it. Dates are YYYY-MM-DD. */
export type ContractRow = {
  id: string;
  filename: string;
  startsOn: string;
  /** Null for an open-ended contract. */
  endsOn: string | null;
  /** When the PDF was saved, as a timestamp. */
  submittedAt: string;
};

export type ContractStatus = "active" | "ended" | "upcoming";

const CONTRACT_STATUS_LABEL: Record<ContractStatus, string> = {
  active: "Active",
  ended: "Ended",
  upcoming: "Starts later",
};

/** The bucket's own limit, said here so the admin hears it before the upload. */
export const MAX_CONTRACT_BYTES = 10_485_760;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a value is a YYYY-MM-DD date that exists on the calendar. Pure. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * A contract's status on `today` (YYYY-MM-DD). It runs through its end date
 * inclusive, so a contract ending today is still active. Pure.
 */
export function contractStatus(c: Pick<ContractRow, "startsOn" | "endsOn">, today: string): ContractStatus {
  if (c.startsOn > today) return "upcoming";
  if (c.endsOn !== null && c.endsOn < today) return "ended";
  return "active";
}

/**
 * The contract in force on `today`: of the active ones, the one that started
 * last (a renewal signed before the old contract ran out overlaps it). On the
 * same start the first in the list wins, which listContracts makes the newest
 * upload. Null when none is active. Pure.
 */
export function currentContract<C extends Pick<ContractRow, "startsOn" | "endsOn">>(rows: readonly C[], today: string): C | null {
  let best: C | null = null;
  for (const c of rows) {
    if (contractStatus(c, today) !== "active") continue;
    if (!best || c.startsOn > best.startsOn) best = c;
  }
  return best;
}

/** A contract's status in a list: one still running that a newer one took over from is "replaced". */
type ListedStatus = ContractStatus | "replaced";

export const LISTED_STATUS_LABEL: Record<ListedStatus, string> = { ...CONTRACT_STATUS_LABEL, replaced: "Replaced" };

/** The status a contract shows beside the others, `current` being currentContract's answer for them. Pure. */
export function listedStatus(c: ContractRow, current: ContractRow | null, today: string): ListedStatus {
  const status = contractStatus(c, today);
  return status === "active" && current !== null && c.id !== current.id ? "replaced" : status;
}

/** What deleting a contract does to the one in force, said before it is done. Pure. */
export function afterDeleting(row: ContractRow, rows: readonly ContractRow[], today: string): string {
  const current = currentContract(rows, today);
  if (!current) return "There is no current contract, and deleting this one does not change that.";
  if (current.id !== row.id) return "The current contract stays as it is.";
  const next = currentContract(rows.filter((c) => c.id !== row.id), today);
  return next ? `${next.filename} becomes the current contract.` : "No current contract is left.";
}

/** What the model read from a contract PDF, as the check panel starts from it. */
export type DatesRead = {
  startsOn: string | null;
  endsOn: string | null;
  /** True when the contract says it has no end date. */
  openEnded: boolean;
  /** False when nothing could be read: the panel then starts empty. */
  read: boolean;
};

/** What the check panel says above the dates it starts from. Pure. */
export function datesReadNote(dates: DatesRead): string {
  if (!dates.read) return "The dates could not be read from this file. Enter them from the contract.";
  if (dates.openEnded && !dates.startsOn) {
    return "This contract has no end date. Its start date could not be read, so enter it from the contract.";
  }
  return "Dates read from the PDF. Check them against the contract before you save.";
}

/** The dates an admin saves, checked before anything is stored. Pure. */
export function contractDatesRefusal(startsOn: string, endsOn: string | null): string | null {
  if (!isIsoDate(startsOn)) return "Enter the date the contract starts.";
  if (endsOn !== null && !isIsoDate(endsOn)) return "Enter the date the contract ends, or tick No end date.";
  if (endsOn !== null && endsOn < startsOn) return "The end date is before the start date.";
  return null;
}
