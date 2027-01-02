// Who a payroll line can be paid to, and the employer a workbook belongs to:
// read here for both the Finance → Payroll upload and
// scripts/payroll-backfill.mts, so a month loaded by the script is matched
// against exactly the people an upload of the same file would be. This is not a
// "use server" file, so neither function is reachable as a server action.
import { mustRows } from "@/kernel/data/read";
import { teamMemberNamesWithEmail } from "@/kernel/data/team-members";
import { listEmploymentDates, listTeamMemberPeople } from "@/kernel/data/team-members-lists";
import { personName, shownNameForms } from "@/kernel/config/people-name";
import { taxIdentifiersOfEveryone } from "@/entities/contacts";
import { legalEntityCountries } from "@/entities/org";
import type { PayrollPerson } from "@/entities/finance/lib/payroll/match";

export async function payrollPeople(): Promise<PayrollPerson[]> {
  // Leavers too: a workbook for a past month pays people who have since left.
  const everyone = { statuses: "any", employment: "any" } as const;
  const [members, dates, sensRes] = await Promise.all([listTeamMemberPeople(everyone), listEmploymentDates(everyone), taxIdentifiersOfEveryone()]);
  const named = await teamMemberNamesWithEmail(members.map((m) => m.id));
  const datesOf = new Map(dates.map((d) => [d.id, d]));
  const sens = new Map(
    mustRows(sensRes, "[finance/payroll] people_sensitive").map((s) => [s.person_id, s]),
  );
  return members.map((t) => {
    const s = sens.get(t.person_id);
    const person = named.get(t.id)?.people;
    return {
      teamMemberId: t.id,
      label: personName(person, "Team member"),
      // Every name on the record is tried: the workbook may use any of them.
      names: [person?.full_name, ...shownNameForms(person?.display_name), person?.preferred_name].filter((n): n is string => Boolean(n)),
      ids: [s?.tax_code, s?.national_id_number].filter((v): v is string => Boolean(v)).map(String),
      startDate: datesOf.get(t.id)?.start_date ?? null,
      endDate: datesOf.get(t.id)?.end_date ?? null,
    };
  });
}

// Every workbook so far is the Vietnamese entity's.
export async function vietnamEntityId(): Promise<string> {
  const entities = mustRows(await legalEntityCountries(), "[finance/payroll] legal_entities");
  const vn = entities.filter((e) => (e.country ?? "").toUpperCase() === "VN");
  if (vn.length !== 1) throw new Error("Expected exactly one Vietnamese legal entity.");
  return vn[0].id;
}
