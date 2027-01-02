import { handOverDeals, setDealOwnerOnPipeline, setDealSourceOnPipeline } from "@/entities/crm";
import { shortDay } from "@/kernel/config/dates";
import { peopleOnRecord } from "@/kernel/identity/team-people";
import { isOpenStage, kindOf } from "../lib/profile";
import { checkFieldValue, type FieldValue } from "../lib/rules/field-values";
import { checkRepPick, repChangeNote } from "../lib/rules/rep-change";
import { byHandLine, checkNextContact } from "../lib/rules/set-by-hand";
import { checkSourcePick, sourceChangeNote } from "../lib/rules/source-change";
import { noteChange } from "./activity";
import { mustWrite, salesDb } from "./db";
import { opportunitiesOn, OPPORTUNITY_NOT_FOUND, readOpportunity } from "./opportunities";
import type { SalesPipeline } from "./pipeline";
import { onRota, type SalesPerson } from "./rota";

// Changes to the record itself: where it came from, who holds it, the next
// contact's day, and the company's own fields. Each is checked, saved, and
// written in the history, so the next person sees what it was before.

type Actor = { personId: string | null };
export type Changed = { ok: true; message: string | null } | { ok: false; error: string };
const TRY_AGAIN = { ok: false as const, error: "The change was not saved. Please try again." };
const OFF_RECORD = "Someone no longer on record";

/** Runs crm's half of a change, which throws when nothing was written. */
async function onDeal(what: string, write: () => Promise<void>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (err) {
    console.error(`[sales] ${what} was not saved`, err instanceof Error ? err.message : err);
    return false;
  }
}

/** Where it came from, and who referred them. crm's copy is written first, so the two never disagree with sales ahead. */
export async function setSource(dealId: string, typed: { source: string; referrer: string }, actor: Actor): Promise<Changed> {
  const opportunity = await readOpportunity(dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const { pipeline, details: d } = opportunity;
  const pick = checkSourcePick(typed, pipeline.profile.sources);
  if (!pick.ok) return pick;
  const note = sourceChangeNote({ source: d.source, referrer: d.referrer_name }, pick);
  if (!note) return { ok: true, message: null };
  if (!(await onDeal("the deal's source", () => setDealSourceOnPipeline(pipeline.id, dealId, pick.source)))) return TRY_AGAIN;
  // Someone else is named, so the teammate linked as the referrer no longer is.
  mustWrite(await salesDb.from("sales_opportunities").update({ source: pick.source, referrer_name: pick.referrer, referrer_person_id: null }).eq("deal_id", dealId), "the source");
  await noteChange(dealId, opportunity.stage.id, note, actor);
  return { ok: true, message: note };
}

/** Gives one open opportunity to someone else on its kind's rota. */
export async function setRep(dealId: string, to: string, actor: Actor): Promise<Changed> {
  const opportunity = await readOpportunity(dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const { pipeline, stage, ownerId } = opportunity;
  if (!isOpenStage(pipeline.profile, stage.key)) return { ok: false, error: "A won or lost opportunity stays with whoever has it." };
  const kind = kindOf(pipeline.profile, opportunity.kind);
  const people = (await onRota(pipeline))[kind.key].people;
  const pick = checkRepPick({ to, current: ownerId }, people.map((p) => p.id), kind);
  if (!pick.ok) return pick;
  if (!pick.changed) return { ok: true, message: null };
  if (!(await onDeal("who has the opportunity", () => setDealOwnerOnPipeline(pipeline.id, dealId, to)))) return TRY_AGAIN;
  const before = ownerId ? ((await peopleOnRecord([ownerId])).get(ownerId)?.name ?? OFF_RECORD) : null;
  const note = repChangeNote(kind, before, people.find((p) => p.id === to)?.name ?? OFF_RECORD);
  await noteChange(dealId, stage.id, note, actor);
  return { ok: true, message: note };
}

/** Moves the next contact to a day someone names. */
export async function setNextContact(dealId: string, on: string, actor: Actor, today: string): Promise<Changed> {
  const opportunity = await readOpportunity(dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const set = checkNextContact(opportunity.pipeline.profile, { stage: opportunity.stage.key, kind: opportunity.kind }, on, today);
  if (!set.ok) return set;
  mustWrite(await salesDb.from("sales_opportunities").update({ next_follow_up_on: set.on }).eq("deal_id", dealId), "the next contact");
  const note = byHandLine("Next contact", shortDay(set.on));
  await noteChange(dealId, opportunity.stage.id, note, actor);
  return { ok: true, message: note };
}

/** Sets one of the company's own fields. Saved over the fields as they were read, so two people setting two of them at once never lose one. */
export async function setField(dealId: string, key: string, typed: string | boolean, actor: Actor): Promise<{ ok: true; value: FieldValue } | { ok: false; error: string }> {
  const opportunity = await readOpportunity(dealId);
  if (!opportunity) return { ok: false, error: OPPORTUNITY_NOT_FOUND };
  const field = opportunity.pipeline.profile.fields.find((f) => f.key === key);
  if (!field) return { ok: false, error: "Pick a field." };
  const checked = checkFieldValue(field, typed);
  if (!checked.ok) return checked;
  const { details: d } = opportunity;
  if ((d.fields[key] ?? null) === checked.value) return checked;
  const others = Object.fromEntries(Object.entries(d.fields).filter(([k]) => k !== key));
  const fields = checked.value === null ? others : { ...others, [key]: checked.value };
  const res = await salesDb.from("sales_opportunities").update({ fields }).eq("deal_id", dealId).eq("updated_at", d.updated_at).select("deal_id");
  mustWrite(res, "a field");
  if (!res.data?.length) return { ok: false, error: "Someone changed it meanwhile. Reload and try again." };
  await noteChange(dealId, opportunity.stage.id, checked.value === null ? `${field.label} cleared.` : byHandLine(field.label, typeof typed === "string" ? typed.trim() : "yes"), actor);
  return checked;
}

/** Everything open that one person has on this pipeline goes to another on a rota: for someone leaving, or away for long. */
export async function handOver(pipeline: SalesPipeline, from: string, to: string, actor: Actor): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  if (from === to) return { ok: false, error: "Choose two different people." };
  const rota = await onRota(pipeline);
  const people = new Map(Object.values(rota).flatMap((r) => r.people.map((p) => [p.id, p.name] as const)));
  const toName = people.get(to);
  if (!toName) return { ok: false, error: "Hand over to someone on a rota." };
  const theirs = (await opportunitiesOn(pipeline)).filter((o) => o.ownerId === from && isOpenStage(pipeline.profile, o.stage.key));
  const moved = new Set(await handOverDeals(pipeline.id, from, to));
  const fromName = (await peopleOnRecord([from])).get(from)?.name ?? OFF_RECORD;
  const lines = theirs
    .filter((o) => moved.has(o.dealId))
    .map((o) => ({ deal_id: o.dealId, stage_id: o.stage.id, kind: "note", body: repChangeNote(kindOf(pipeline.profile, o.kind), fromName, toName), logged_by: actor.personId }));
  if (lines.length > 0) mustWrite(await salesDb.from("sales_activity").insert(lines), "the handover, in each one's activity");
  return { ok: true, moved: moved.size };
}

/** Everyone who has an open opportunity here, for choosing whose to hand over. */
export async function holders(pipeline: SalesPipeline): Promise<SalesPerson[]> {
  const ids = (await opportunitiesOn(pipeline)).flatMap((o) => (o.ownerId && isOpenStage(pipeline.profile, o.stage.key) ? [o.ownerId] : []));
  const names = await peopleOnRecord([...new Set(ids)]);
  return [...new Set(ids)].map((id) => ({ id, name: names.get(id)?.name ?? OFF_RECORD })).sort((a, b) => a.name.localeCompare(b.name));
}
