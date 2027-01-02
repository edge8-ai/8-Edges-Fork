import { createDeal, removeNewDeal } from "@/entities/crm";
import { firstStage, type KindKey } from "../lib/profile";
import { nextFollowUp } from "../lib/rules/next-follow-up";
import { openOnSubject, returningOnSubject } from "../lib/rules/on-subject";
import { canBeReached, contactKind, NO_ONE_TO_REACH, withOnePerson } from "../lib/rules/party";
import { askedForTakes, holderTakes, routeEnquiry } from "../lib/rules/route-enquiry";
import { checkSourcePick } from "../lib/rules/source-change";
import { addContacts, pickedPeople, withPersonOnFile, type ContactInput } from "./contacts";
import { mustWrite, salesDb } from "./db";
import { holidaysAround } from "./follow-ups";
import { opportunitiesOn } from "./opportunities";
import { stageByKey, type SalesPipeline } from "./pipeline";
import { awayToday, onRota, turnOrders } from "./rota";
import { oneLine, subjectAt, subjectIdFor, subjectLine, type SubjectContact, type SubjectWithContacts } from "./subjects";

export type NewOpportunity = {
  kind: KindKey;
  subject: string;
  detail: string;
  contacts: ContactInput[];
  source: string;
  referrer: string;
  /** The teammate who referred them, when it was one. */
  referrerPersonId?: string | null;
  /** The salesperson the customer asked for. */
  askedFor?: string | null;
  note: string;
};
export type NewOpportunityResult = { ok: true; dealId: string; assignedTo: string | null } | { ok: false; error: string };

const NOT_SAVED = "The opportunity was not saved. Please try again.";
const PICKED_GONE = "Someone picked from contacts is no longer on file. Remove them and pick again.";

/** Takes back what a save made before it failed. Failures are logged: the person is told the save failed either way. */
async function takeBack(pipelineId: string, dealId: string | null, contactIds: readonly string[]): Promise<void> {
  if (dealId) {
    await removeNewDeal(pipelineId, dealId).catch((err: unknown) =>
      console.error(`[sales] a new opportunity failed, and its deal ${dealId} was not taken back`, err instanceof Error ? err.message : err),
    );
  }
  for (const id of contactIds) {
    const res = await salesDb.from("sales_subject_contacts").delete().eq("id", id);
    if (res.error) console.error(`[sales] a new opportunity failed, and the contact ${id} it made was not taken back`, res.error.message);
  }
}

/** The subject and who is on it: a known one keeps the contacts it has. `made` is the contacts this added. */
async function subjectWithContacts(pipeline: SalesPipeline, input: NewOpportunity, contacts: readonly ContactInput[], known: SubjectWithContacts | null): Promise<{ id: string; contacts: SubjectContact[]; made: string[] }> {
  if (known && known.contacts.length > 0) return { id: known.id, contacts: await withPersonOnFile(known.contacts), made: [] };
  const id = known?.id ?? (await subjectIdFor(pipeline.profileId, input.subject, input.detail));
  const added = await addContacts(id, contacts, 0);
  if (!added) throw new Error("[sales] the same contact was typed twice");
  return { id, contacts: added, made: added.map((c) => c.id) };
}

/**
 * Adds an opportunity at the pipeline's first stage and gives it to someone: whoever the customer
 * asked for, else whoever has the subject now or had it last, else the next in turn.
 */
export async function addOpportunity(pipeline: SalesPipeline, input: NewOpportunity, actor: { email: string; personId: string | null }, today: string): Promise<NewOpportunityResult> {
  const { profile } = pipeline;
  if (!profile.kinds.some((k) => k.key === input.kind)) return { ok: false, error: "Pick a kind." };
  if (oneLine(input.subject) === "") return { ok: false, error: `Add the ${profile.subject.one}.` };
  const source = checkSourcePick({ source: input.source, referrer: input.referrer }, profile.sources);
  if (!source.ok) return source;
  const picked = await pickedPeople(input.contacts.flatMap((c) => (c.personId ? [c.personId] : [])));
  if (input.contacts.some((c) => c.personId && !picked.has(c.personId))) return { ok: false, error: PICKED_GONE };
  const contacts = withOnePerson(input.contacts.filter((c) => c.personId || oneLine(c.name) !== "").map((c) => (c.personId ? { ...c, name: picked.get(c.personId) ?? c.name } : c)));

  const known = await subjectAt(pipeline.profileId, input.subject, input.detail);
  const reachable = known?.contacts.length ? known.contacts.some((c) => c.person_id || c.company_id || contactKind(c.contact) === "phone") : contacts.some(canBeReached);
  if (!reachable) return { ok: false, error: NO_ONE_TO_REACH };

  let made: string[] = [];
  let dealId: string | null = null;
  try {
    const subject = await subjectWithContacts(pipeline, input, contacts, known);
    made = subject.made;
    const primary = subject.contacts.find((c) => c.person_id) ?? subject.contacts.find((c) => c.company_id);
    if (!primary) {
      await takeBack(pipeline.id, null, made);
      return { ok: false, error: NO_ONE_TO_REACH };
    }

    const [there, away, holidays, rota] = await Promise.all([opportunitiesOn(pipeline), awayToday(today), holidaysAround(today), onRota(pipeline)]);
    const orders = turnOrders(rota, there);
    const holderOf = (on: Map<string, { ownerId: string | null }>) => holderTakes(on.get(subject.id)?.ownerId ?? null, orders, away);
    const assignedTo =
      askedForTakes(input.askedFor ?? null, input.kind, orders, away) ??
      holderOf(openOnSubject(there, profile)) ??
      holderOf(returningOnSubject(there, profile)) ??
      routeEnquiry(input.kind, orders, away, rota[input.kind]?.chosen ?? null);

    const created = await createDeal(
      {
        pipeline_id: pipeline.id,
        stage_id: stageByKey(pipeline, firstStage(profile)).id,
        title: subjectLine({ name: oneLine(input.subject), detail: oneLine(input.detail) }),
        person_id: primary.person_id,
        company_id: primary.person_id ? null : primary.company_id,
        owner_id: assignedTo,
        source: source.source,
      },
      { movedBy: actor.email, note: "New opportunity" },
    );
    if (!created.ok) throw new Error(created.error);
    dealId = created.id;

    const row = {
      deal_id: dealId,
      profile_id: pipeline.profileId,
      kind: input.kind,
      subject_id: subject.id,
      source: source.source,
      referrer_name: source.referrer,
      referrer_person_id: source.referrer ? (input.referrerPersonId ?? null) : null,
      asked_for_person_id: input.askedFor ?? null,
      note: input.note.trim() || null,
      next_step: profile.nextSteps.new,
      next_follow_up_on: nextFollowUp({ after: "new" }, profile, today, holidays),
      created_by: actor.personId,
    };
    mustWrite(await salesDb.from("sales_opportunities").insert(row), "a new opportunity's details");
    return { ok: true, dealId, assignedTo };
  } catch (err) {
    console.error("[sales] a new opportunity failed part way and was taken back", err instanceof Error ? err.message : err);
    await takeBack(pipeline.id, dealId, made);
    return { ok: false, error: NOT_SAVED };
  }
}
