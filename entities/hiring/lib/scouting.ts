import { companyOs } from "@/kernel/data/supabase";
import { FAMILY_BY_KEY, type RoleFamilyKey } from "./role-families";

// Scouted candidates: people the talent team finds itself, with no job advert
// behind them (T1.105). Every application names a job requisition (the column
// is not null) and the candidate pool is built from applications, so a scouted
// candidate is filed under a scouting requisition: one per role family, plus
// one for "no role yet". metadata.role_family puts its candidates under that
// family's tab in the pool.
//
// A scouting requisition is born closed and not public, with no closed_at.
// Every reader of requisitions passes a closed one by: the careers site and
// the open-role lists ask for open ones, the hiring chain drives open ones,
// the team Hiring board lists closed ones by closed_at, and the morning list
// skips applications to a closed one. The admin Jobs page lists every
// requisition, so it leaves out the ones marked metadata.scouting.

/** The metadata every scouting requisition carries; the Jobs page filters on it. */
export const SCOUTING_MARK = { scouting: true } as const;

/** Whether a requisition's metadata marks it as a scouting one. */
export function isScoutingRequisition(metadata: unknown): boolean {
  return typeof metadata === "object" && metadata !== null && (metadata as { scouting?: unknown }).scouting === true;
}

/** The row a scouting requisition is created with. */
export function scoutingRequisitionRow(family: RoleFamilyKey | null) {
  const label = family ? FAMILY_BY_KEY[family].label : null;
  return {
    title: label ? `Scouted: ${label}` : "Scouted: no role yet",
    status: "closed" as const,
    is_public: false,
    description: "Candidates the talent team found themselves, added from the candidate pool. Not a job advert.",
    metadata: family ? { ...SCOUTING_MARK, role_family: family } : { ...SCOUTING_MARK },
  };
}

type ScoutingRow = { id: string; metadata: { role_family?: string } | null };

/**
 * The scouting requisition for a role family (null: no role yet), created the
 * first time it is needed. Two first adds at the same moment can each create
 * one; the oldest is always the one used after that, so the pair stays
 * harmless and every later candidate lands on the same requisition.
 */
export async function scoutingRequisitionId(family: RoleFamilyKey | null): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await companyOs
    .from("job_requisitions")
    .select("id, metadata")
    .filter("metadata->>scouting", "eq", "true")
    .order("created_at", { ascending: true });
  if (error) return { ok: false, error: error.message };
  const found = ((data ?? []) as unknown as ScoutingRow[]).find((r) => (r.metadata?.role_family ?? null) === family);
  if (found) return { ok: true, id: found.id };

  const { data: created, error: insErr } = await companyOs
    .from("job_requisitions")
    .insert(scoutingRequisitionRow(family))
    .select("id")
    .single();
  if (insErr || !created) return { ok: false, error: insErr?.message ?? "Could not create the scouting requisition." };
  return { ok: true, id: created.id as string };
}
