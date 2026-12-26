// The profiles as they are stored: one per pipeline, a document checked at
// every read as well as every write, so one edited by hand, or written by an
// older schema, is reported rather than run.
import { createPipeline, dealsOnPipeline, pipelineWithStages } from "@/entities/crm";
import { mustPages, mustRows } from "@/kernel/data/read";
import { parseProfile, type SalesProfile } from "../lib/profile";
import { matchStages } from "../lib/stage-match";
import { isDuplicate, salesDb } from "./db";

const SUMMARY = "id, pipeline_id, name, version, saved_by, saved_at";

/** A profile as a list shows it: no document. */
export type ProfileSummary = { id: string; pipelineId: string; name: string; version: number; savedBy: string | null; savedAt: string };
/** A profile with its document; `profile` is null when what is stored no longer passes, and `problems` says why. */
export type StoredProfile = ProfileSummary & ({ profile: SalesProfile; problems: null } | { profile: null; problems: string[] });

type SummaryRow = { id: string; pipeline_id: string; name: string; version: number; saved_by: string | null; saved_at: string };
const summaryOf = (r: SummaryRow): ProfileSummary => ({ id: r.id, pipelineId: r.pipeline_id, name: r.name, version: r.version, savedBy: r.saved_by, savedAt: r.saved_at });

/** Every profile, by name: one for each way the company sells. */
export async function listSalesProfiles(): Promise<ProfileSummary[]> {
  return (mustRows(await salesDb.from("sales_profiles").select(SUMMARY).order("name").order("id"), "[sales] profiles") as unknown as SummaryRow[]).map(summaryOf);
}

export async function readSalesProfile(id: string): Promise<StoredProfile | null> {
  const rows = mustRows(await salesDb.from("sales_profiles").select(`${SUMMARY}, document`).eq("id", id).limit(1), "[sales] a profile") as unknown as (SummaryRow & { document: unknown })[];
  const row = rows[0];
  if (!row) return null;
  const parsed = parseProfile(row.document);
  return parsed.ok ? { ...summaryOf(row), profile: parsed.profile, problems: null } : { ...summaryOf(row), profile: null, problems: parsed.problems };
}

type Refused = { ok: false; problems: string[] };

/**
 * Starts a way of selling: the pipeline in crm with the profile's stages, and the profile on it. A
 * pipeline by that slug already there is used when it has every stage, so a start that stopped half
 * way is finished by doing it again.
 */
export async function startSalesPipeline(input: { name: string; document: unknown; savedBy: string | null }): Promise<{ ok: true; id: string } | Refused> {
  const parsed = parseProfile(input.document);
  if (!parsed.ok) return parsed;
  const { profile } = parsed;
  const name = input.name.trim();
  if (name === "") return { ok: false, problems: ["Give it a name."] };

  const there = await pipelineWithStages(profile.pipeline);
  if (there) {
    const { problems } = matchStages(profile, there.stages);
    if (problems.length > 0) return { ok: false, problems };
  }
  const pipeline = there ? { ok: true as const, id: there.id } : await createPipeline({ slug: profile.pipeline, name, stages: profile.stages });
  if (!pipeline.ok) return { ok: false, problems: [pipeline.error] };

  const res = await salesDb.from("sales_profiles").insert({ pipeline_id: pipeline.id, name, document: profile, saved_by: input.savedBy }).select("id").single();
  if (isDuplicate(res.error)) return { ok: false, problems: [`The pipeline "${profile.pipeline}" has a profile already.`] };
  if (res.error || !res.data) return { ok: false, problems: [res.error?.message ?? "The profile was not saved."] };
  return { ok: true, id: (res.data as { id: string }).id };
}

/** What an edited profile would leave behind: opportunities at a stage or of a kind it no longer has, which no screen would show. */
async function leftBehind(stored: ProfileSummary, next: SalesProfile, onCrm: readonly { id: string; name: string }[], kept: ReadonlySet<string>): Promise<string[]> {
  const rows = await mustPages<{ deal_id: string; kind: string }>("[sales] the kinds of a profile's opportunities", (from, to) =>
    salesDb.from("sales_opportunities").select("deal_id, kind").eq("profile_id", stored.id).order("deal_id").range(from, to),
  );
  const kindOf = new Map(rows.map((r) => [r.deal_id, r.kind]));
  const stageNames = new Map(onCrm.map((s) => [s.id, s.name]));
  const at = new Map<string, number>();
  const of = new Map<string, number>();
  const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
  for (const deal of await dealsOnPipeline(stored.pipelineId)) {
    const kind = kindOf.get(deal.id);
    if (kind === undefined) continue;
    if (deal.stage_id && !kept.has(deal.stage_id)) count(at, stageNames.get(deal.stage_id) ?? "a stage crm removed");
    if (!next.kinds.some((k) => k.key === kind)) count(of, kind);
  }
  const many = (n: number) => `${n} ${n === 1 ? "opportunity" : "opportunities"}`;
  return [
    ...[...at].map(([name, n]) => `The stage "${name}" still has ${many(n)}. Move them first.`),
    ...[...of].map(([kind, n]) => `The kind "${kind}" still has ${many(n)}, so it stays.`),
  ];
}

/** Said to whoever saves over an edit they have not seen. */
export const PROFILE_CHANGED = "Someone else saved this profile after you opened it. Reload to see their change, then make yours again.";

/**
 * Saves an edit over the version the editor opened, and only over that one. Refused when it names a
 * stage the pipeline does not have, or drops one that opportunities are still at.
 */
export async function saveSalesProfile(id: string, openedVersion: number, edit: { name: string; document: unknown; savedBy: string | null }): Promise<{ ok: true; version: number } | Refused> {
  const parsed = parseProfile(edit.document);
  if (!parsed.ok) return parsed;
  const { profile } = parsed;
  const stored = await readSalesProfile(id);
  if (!stored) return { ok: false, problems: ["That profile was not found."] };

  const pipeline = await pipelineWithStages(profile.pipeline);
  if (pipeline?.id !== stored.pipelineId) return { ok: false, problems: ["A profile stays on the pipeline it was started on."] };
  const { stages, problems } = matchStages(profile, pipeline.stages);
  if (problems.length > 0) return { ok: false, problems };
  const left = await leftBehind(stored, profile, pipeline.stages, new Set(stages.map((s) => s.id)));
  if (left.length > 0) return { ok: false, problems: left };

  const version = openedVersion + 1;
  const res = await salesDb
    .from("sales_profiles")
    .update({ name: edit.name.trim() || stored.name, document: profile, version, saved_by: edit.savedBy, saved_at: new Date().toISOString() })
    .eq("id", id)
    .eq("version", openedVersion)
    .select("version");
  if (res.error) return { ok: false, problems: [res.error.message] };
  return (res.data ?? []).length > 0 ? { ok: true, version } : { ok: false, problems: [PROFILE_CHANGED] };
}
