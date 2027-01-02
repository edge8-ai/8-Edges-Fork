// The questions another entity asks of the deals on one pipeline of its own. The
// sales entity keeps a company's opportunities: each is a deal here, with what
// it is about and what was said kept in sales' own tables. crm stays the only
// writer of `deals`, so these are its door, and each names the pipeline it is
// asked about: a deal on any other is not found.
//
// Nothing here authorises. The caller guards, checks its own rules first, and
// records the change where its people read it.
import { mustPages, mustPagesIn, mustRows } from "@/kernel/data/read";
import { companyOs } from "@/kernel/data/supabase";
import { MOVED_MEANWHILE, moveDealToStage, type Mover } from "../lib/deal-close";
import type { StageRow } from "../lib/deal-stage";

/** A pipeline found by its slug, with its stages in order; null when there is none. */
export async function pipelineWithStages(slug: string): Promise<{ id: string; stages: StageRow[] } | null> {
  const rows = mustRows(
    await companyOs.from("pipelines").select("id, pipeline_stages(id, name, position, is_won, is_lost)").eq("slug", slug).limit(1),
    "[crm] pipeline by slug",
  ) as { id: string; pipeline_stages: StageRow[] }[];
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, stages: [...row.pipeline_stages].sort((a, b) => a.position - b.position) };
}

/**
 * Makes a pipeline with these stages, in the order given. All or nothing: a pipeline whose stages
 * were refused is taken back, so a second try does not find half of one.
 */
export async function createPipeline(input: {
  slug: string;
  name: string;
  stages: readonly { name: string; outcome: "open" | "won" | "lost" }[];
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const made = await companyOs.from("pipelines").insert({ slug: input.slug, name: input.name, kind: "sales" }).select("id").single();
  if (made.error || !made.data) return { ok: false, error: made.error?.message ?? "The pipeline was not created." };
  const pipelineId = made.data.id;
  const stages = await companyOs.from("pipeline_stages").insert(
    input.stages.map((s, position) => ({ pipeline_id: pipelineId, name: s.name, position, is_won: s.outcome === "won", is_lost: s.outcome === "lost" })),
  );
  if (!stages.error) return { ok: true, id: pipelineId };
  const undone = await companyOs.from("pipelines").delete().eq("id", pipelineId);
  if (undone.error) console.error("[crm] a pipeline's stages were refused, and the pipeline was not taken back", undone.error.message);
  return { ok: false, error: stages.error.message };
}

export type PipelineDeal = {
  id: string;
  title: string;
  stage_id: string | null;
  status: "open" | "won" | "lost";
  owner_id: string | null;
  person_id: string | null;
  company_id: string | null;
  created_at: string;
  closed_at: string | null;
};

const DEAL_COLUMNS = "id, title, stage_id, status, owner_id, person_id, company_id, created_at, closed_at";

/** Every live (not archived) deal on a pipeline, newest first. */
export async function dealsOnPipeline(pipelineId: string): Promise<PipelineDeal[]> {
  return mustPages<PipelineDeal>("[crm] deals on a pipeline", (from, to) =>
    companyOs
      .from("deals")
      .select(DEAL_COLUMNS)
      .eq("pipeline_id", pipelineId)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/** These live deals of a pipeline, newest first, so a page that shows some never reads the rest. */
export async function dealsOnPipelineByIds(pipelineId: string, ids: readonly string[]): Promise<PipelineDeal[]> {
  const rows = await mustPagesIn<PipelineDeal>([...new Set(ids)], "[crm] deals on a pipeline by id", (slice, from, to) =>
    companyOs.from("deals").select(DEAL_COLUMNS).eq("pipeline_id", pipelineId).in("id", slice).is("archived_at", null).order("id").range(from, to),
  );
  return rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** One live deal on a pipeline, or null. */
export async function dealOnPipeline(pipelineId: string, dealId: string): Promise<PipelineDeal | null> {
  return (await dealsOnPipelineByIds(pipelineId, [dealId]))[0] ?? null;
}

/**
 * Moves a deal to one of its pipeline's stages through moveDealToStage, so the stage log, the lead
 * and a win follow from it as for every deal. It is won without an amount: what the company earns
 * from it is kept by the caller. `fromStageId` is the stage the caller's rules were checked at; the
 * move is refused if the deal left it meanwhile.
 *
 * `moved` says whether this move saved the stage, since what follows it can fail after it did, and
 * `alreadyThere` that what moved the deal meanwhile took it to this same stage.
 */
export async function moveDealOnPipeline(
  pipelineId: string,
  input: { dealId: string; toStageId: string; fromStageId: string; mover: Mover; lostReason?: string; note?: string | null },
): Promise<{ ok: true } | { ok: false; error: string; moved: boolean; alreadyThere?: true }> {
  if (!(await dealOnPipeline(pipelineId, input.dealId))) return { ok: false, error: "That deal was not found.", moved: false };
  const result = await moveDealToStage({ ...input, wonWithoutAmount: true });
  if (result.ok) return { ok: true };
  const there = (await dealOnPipeline(pipelineId, input.dealId))?.stage_id === input.toStageId;
  if (result.error === MOVED_MEANWHILE) return { ok: false, error: result.error, moved: false, ...(there ? { alreadyThere: true as const } : {}) };
  return { ok: false, error: result.error, moved: there };
}

type DealMove = { deal_id: string; to_stage_id: string | null; moved_at: string };

/** Every stage-log row of these deals, oldest first; a deal's first is the one its creation wrote. */
export async function movesOfDeals(dealIds: readonly string[]): Promise<DealMove[]> {
  const rows = await mustPagesIn<DealMove>(dealIds, "[crm] stage log of deals", (slice, from, to) =>
    companyOs.from("deal_stage_log").select("deal_id, to_stage_id, moved_at").in("deal_id", slice).order("moved_at").order("id").range(from, to),
  );
  return rows.sort((a, b) => Date.parse(a.moved_at) - Date.parse(b.moved_at));
}

/**
 * Takes back a deal a save has just created and then failed to finish, so the save is all or
 * nothing; its stage log goes with it. Only for that: a deal anyone has worked on is archived.
 */
export async function removeNewDeal(pipelineId: string, dealId: string): Promise<void> {
  const res = await companyOs.from("deals").delete().eq("pipeline_id", pipelineId).eq("id", dealId);
  if (res.error) throw new Error(`[crm] take back a deal: ${res.error.message}`);
}

/** Changes one live deal; a deal archived since it was read matches nothing, and saying so keeps a history from recording a change that never was. */
async function changeDeal(pipelineId: string, dealId: string, change: { owner_id: string } | { source: string }, what: string): Promise<void> {
  const res = await companyOs.from("deals").update(change).eq("pipeline_id", pipelineId).eq("id", dealId).is("archived_at", null).select("id");
  if (res.error) throw new Error(`[crm] ${what}: ${res.error.message}`);
  if ((res.data ?? []).length === 0) throw new Error(`[crm] ${what}: the deal is no longer live`);
}

/** Gives one live deal to someone. */
export const setDealOwnerOnPipeline = (pipelineId: string, dealId: string, ownerId: string): Promise<void> => changeDeal(pipelineId, dealId, { owner_id: ownerId }, "a deal's owner");

/** Sets where one live deal came from. */
export const setDealSourceOnPipeline = (pipelineId: string, dealId: string, source: string): Promise<void> => changeDeal(pipelineId, dealId, { source }, "a deal's source");

/** Gives every open deal `from` holds on this pipeline to `to`, in one statement so none is left halfway, and answers the ids it moved. */
export async function handOverDeals(pipelineId: string, from: string, to: string): Promise<string[]> {
  const res = await companyOs
    .from("deals")
    .update({ owner_id: to })
    .eq("pipeline_id", pipelineId)
    .eq("owner_id", from)
    .eq("status", "open")
    .is("archived_at", null)
    .select("id");
  if (res.error) throw new Error(`[crm] hand over deals: ${res.error.message}`);
  return ((res.data ?? []) as { id: string }[]).map((r) => r.id);
}
