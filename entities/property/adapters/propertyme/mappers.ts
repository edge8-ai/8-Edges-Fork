import { z } from "zod";
import { zonedInstant } from "@/kernel/config/dates";
import type { Mapped, SourceRow } from "@/entities/property/lib/source";

// PropertyMe's records as rows of the property_* tables. Pure: no I/O.
//
// Each schema lists only the fields we store and lets every one of them be missing or null. A record
// without an Id is the only invalid one: everything else lands. PropertyMe's words for a status, a
// priority and a step are turned into ours here and nowhere else, so no view knows them; a status it
// has not said before is "unknown", which the lists count and show (property_checks_now).
//
// Its date-times mean what they say, except a booking's StartTime, which is the agency's own clock
// with a Z on the end (localClock). A value without an offset is the agency's local time (instantIn),
// and a date column takes its first ten characters (dateOnly).

const str = z.string().nullish();
const bool = z.boolean().nullish();
const num = z.number().nullish();
const int = z.number().int().nullish();
// parseKeepingTimestamps leaves a Timestamp as its exact digit string.
const change = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).nullish();
const id = z.string().min(1);

/** The calendar date of a date-time (its first ten characters), or null. */
export function dateOnly(value: string | null | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

/** The agency's clock at a date-time, whatever offset it is written with, so a 9am booking reads 09:00:00Z. */
export function localClock(value: string | null | undefined, zone: string): string | null {
  const m = value ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(value) : null;
  const minute = m ? zonedInstant(m[1], m[2], zone) : null;
  // zonedInstant works in minutes, and every zone is offset by whole ones.
  return m && minute ? minute.replace(/:00\.000Z$/, `:${m[3] ?? "00"}.000Z`) : null;
}

/** A date-time as an instant: a value with no offset is the agency's local time. */
export function instantIn(value: string | null | undefined, zone: string): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(value) ? value : localClock(value, zone);
}

const changeText = (value: string | number | null | undefined): string | null => (value === null || value === undefined ? null : String(value));
const money = (value: number | null | undefined): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) / 100 : null);

function run<S extends z.ZodTypeAny>(schema: S, record: unknown, build: (r: z.infer<S>) => SourceRow): Mapped {
  const parsed = schema.safeParse(record);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, reason: `${issue?.path.join(".") || "record"}: ${issue?.message ?? "invalid"}` };
  }
  return { ok: true, row: build(parsed.data) };
}

const Member = z.object({ Id: id, Name: str, FirstName: str, LastName: str, RegisteredEmail: str, Teams: str, JobTitle: str });
export function mapMember(record: unknown): Mapped {
  return run(Member, record, (m) => ({
    id: m.Id,
    name: m.Name ?? ([m.FirstName, m.LastName].filter(Boolean).join(" ") || null),
    email: m.RegisteredEmail?.trim().toLowerCase() || null,
    // One text with a bar between the groups, and often one at each end.
    groups: (m.Teams ?? "").split("|").map((g) => g.trim()).filter(Boolean),
    job_title: m.JobTitle ?? null,
    is_present: true,
  }));
}

const Contact = z.object({
  Id: id, Reference: str, NameText: str, Email: str, CellPhone: str, Phone: str,
  IsOwner: bool, IsTenant: bool, IsSupplier: bool, IsArchived: bool, ArchivedOn: str, UpdatedOn: str, Timestamp: change,
});
export function mapContact(record: unknown, zone: string): Mapped {
  return run(Contact, record, (c) => ({
    id: c.Id,
    reference: c.Reference ?? null,
    name: c.NameText ?? null,
    email: c.Email?.trim().toLowerCase() || null,
    phone: c.CellPhone || c.Phone || null,
    is_owner: c.IsOwner ?? false,
    is_tenant: c.IsTenant ?? false,
    is_supplier: c.IsSupplier ?? false,
    is_archived: c.IsArchived ?? false,
    archived_at: instantIn(c.ArchivedOn, zone),
    gone_at: null,
    source_change: changeText(c.Timestamp),
    source_updated_at: instantIn(c.UpdatedOn, zone),
  }));
}

// The live list and the archived one answer the same record; the archived one has no Timestamp.
const Lot = z.object({
  Id: id, Reference: str, AddressText: str, ActiveManagerMemberId: str, OwnerContactId: str, TenantContactId: str,
  IsRental: bool, Vacant: bool, NextInspectionOn: str, IsArchived: bool, ArchivedOn: str, UpdatedOn: str, Timestamp: change,
});
export function mapLot(record: unknown, zone: string): Mapped {
  return run(Lot, record, (l) => ({
    id: l.Id,
    reference: l.Reference ?? null,
    address_text: l.AddressText ?? null,
    manager_id: l.ActiveManagerMemberId || null,
    owner_contact_id: l.OwnerContactId || null,
    tenant_contact_id: l.TenantContactId || null,
    is_rental: l.IsRental ?? false,
    is_vacant: l.Vacant ?? false,
    next_inspection_on: dateOnly(l.NextInspectionOn),
    is_archived: l.IsArchived ?? false,
    archived_at: instantIn(l.ArchivedOn, zone),
    gone_at: null,
    source_change: changeText(l.Timestamp),
    source_updated_at: instantIn(l.UpdatedOn, zone),
  }));
}

// A tenancy never writes the arrears columns: they are its balance's, a separate read (mapBalance).
const Tenancy = z.object({
  Id: id, LotId: str, ContactId: str, TenancyStart: str, TenancyEnd: str, AgreementStart: str, AgreementEnd: str,
  NextReviewDate: str, NextIncreaseDate: str, BreakLease: str, IsActive: bool, IsClosed: bool, RentAmount: num,
  RentPeriod: str, PaidTo: str, EffectivePaidTo: str, UpdatedOn: str,
});
export function mapTenancy(record: unknown, zone: string): Mapped {
  return run(Tenancy, record, (t) => ({
    id: t.Id,
    unit_id: t.LotId || null,
    contact_id: t.ContactId || null,
    starts_on: dateOnly(t.TenancyStart),
    ends_on: dateOnly(t.TenancyEnd),
    agreement_starts_on: dateOnly(t.AgreementStart),
    agreement_ends_on: dateOnly(t.AgreementEnd),
    next_review_on: dateOnly(t.NextReviewDate),
    next_increase_on: dateOnly(t.NextIncreaseDate),
    break_lease_on: dateOnly(t.BreakLease),
    is_active: t.IsActive ?? false,
    is_closed: t.IsClosed ?? false,
    rent_amount: money(t.RentAmount),
    rent_period: t.RentPeriod ?? null,
    // The effective date counts a part payment; the other is the last whole period.
    paid_to: dateOnly(t.EffectivePaidTo) ?? dateOnly(t.PaidTo),
    is_present: true,
    source_updated_at: instantIn(t.UpdatedOn, zone),
  }));
}

// A balance's Id is its tenancy's: a patch onto that row, and only its arrears.
const Balance = z.object({ Id: id, ArrearsDays: int, TotalArrears: num });
export function mapBalance(record: unknown): Mapped {
  return run(Balance, record, (b) => ({ id: b.Id, arrears_days: b.ArrearsDays ?? null, arrears_amount: money(b.TotalArrears) }));
}

const INSPECTION_STATES: Record<string, string> = { Scheduled: "booked", ReScheduled: "booked", Inspected: "held", Closed: "closed" };
const Inspection = z.object({
  Id: id, LotId: str, ManagerMemberId: str, Type: str, Status: str, StartTime: str, DueDate: str, ClosedOn: str,
  IsPublished: bool, UpdatedOn: str, Timestamp: change,
});
export function mapInspection(record: unknown, zone: string): Mapped {
  return run(Inspection, record, (i) => ({
    id: i.Id,
    unit_id: i.LotId || null,
    manager_id: i.ManagerMemberId || null,
    kind: i.Type?.trim().toLowerCase() || null,
    state: INSPECTION_STATES[i.Status ?? ""] ?? "unknown",
    source_status: i.Status ?? null,
    starts_at: localClock(i.StartTime, zone),
    due_on: dateOnly(i.DueDate),
    closed_at: instantIn(i.ClosedOn, zone),
    is_published: i.IsPublished ?? false,
    gone_at: null,
    source_change: changeText(i.Timestamp),
    source_updated_at: instantIn(i.UpdatedOn, zone),
  }));
}

const JOB_STATES: Record<string, string> = {
  Reported: "open", Assigned: "open", Approved: "open", Pending: "open", Quoted: "quoted",
  Cancelled: "closed", Finished: "closed", Completed: "closed",
};
const JOB_RANKS: Record<string, number> = { Urgent: 3, High: 2, Medium: 1, Low: 0 };
const Job = z.object({
  Id: id, LotId: str, Number: int, Summary: str, CreatedOn: str, Status: str, Priority: str, DueDate: str, ClosedOn: str,
  ManagerMemberId: str, UpdatedOn: str, Timestamp: change,
});
export function mapJob(record: unknown, zone: string): Mapped {
  return run(Job, record, (j) => ({
    id: j.Id,
    unit_id: j.LotId || null,
    manager_id: j.ManagerMemberId || null,
    number: j.Number ?? null,
    summary: j.Summary ?? null,
    state: JOB_STATES[j.Status ?? ""] ?? "unknown",
    source_status: j.Status ?? null,
    rank: JOB_RANKS[j.Priority ?? ""] ?? null,
    opened_at: instantIn(j.CreatedOn, zone),
    due_on: dateOnly(j.DueDate),
    closed_at: instantIn(j.ClosedOn, zone),
    gone_at: null,
    source_change: changeText(j.Timestamp),
    source_updated_at: instantIn(j.UpdatedOn, zone),
  }));
}

const TASK_STATES: Record<string, string> = { ToDo: "open", InProgress: "open", Pending: "open", Complete: "closed" };
// A step nobody can read is dropped by catch, so one odd step never costs the task.
const Step = z.object({ Rank: int, Name: str, IsCompleted: bool, CompletedOn: str });
const Task = z.object({
  Id: id, LotId: str, Summary: str, TaskStatus: str, Priority: int, DueDate: str, CreatedOn: str, ClosedOn: str,
  ManagerMemberId: str, TenantContactId: str, TaskChecklists: z.array(Step.nullable().catch(null)).nullish().catch(null), UpdatedOn: str, Timestamp: change,
});
export function mapTask(record: unknown, zone: string): Mapped {
  return run(Task, record, (t) => ({
    id: t.Id,
    unit_id: t.LotId || null,
    manager_id: t.ManagerMemberId || null,
    contact_id: t.TenantContactId || null,
    summary: t.Summary ?? null,
    state: TASK_STATES[t.TaskStatus ?? ""] ?? "unknown",
    source_status: t.TaskStatus ?? null,
    rank: typeof t.Priority === "number" && t.Priority >= 0 && t.Priority <= 3 ? t.Priority : null,
    steps: (t.TaskChecklists ?? []).flatMap((s: z.infer<typeof Step> | null) =>
      s ? [{ rank: s.Rank ?? null, name: s.Name ?? null, done: s.IsCompleted ?? false, done_on: dateOnly(s.CompletedOn) }] : [],
    ),
    opened_at: instantIn(t.CreatedOn, zone),
    due_on: dateOnly(t.DueDate),
    closed_at: instantIn(t.ClosedOn, zone),
    gone_at: null,
    source_change: changeText(t.Timestamp),
    source_updated_at: instantIn(t.UpdatedOn, zone),
  }));
}
