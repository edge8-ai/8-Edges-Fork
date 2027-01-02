import { mustCardSubjectId, type ClosedMustCard, type OpenMustCard } from "../must-cards";
import type { MustDo } from "../must";
import { mustDo } from "./must";

// Must dos and their Workboard cards, for the tests of everything that keeps them in step. Invented
// properties, people and ids: Mika (login m-1, person p-mika), Noor (m-2, p-noor), Tove (m-3, p-tove).

type Key = Pick<MustDo, "id" | "stage">;
type Meta = Record<string, unknown>;

/** Tenancy t-<n>'s arrears round, its first notice due on DUE. */
export const arrears = (n: number, over: Partial<MustDo> = {}): MustDo => mustDo(`arrears:t-${n}:2026-11-01`, { recordId: `t-${n}`, unitId: "unit-1", ...over });
export const DUE = "2026-11-06";
/** What the fixture's first notice says for its due day. */
export const DUE_RULE = "day 5 of the arrears";

export const inspectionReport = (n: number, over: Partial<MustDo> = {}): MustDo =>
  mustDo(`inspection_report:i-${n}`, { rule: "inspection_report", recordKind: "inspection", recordId: `i-${n}`, unitId: "unit-1", evidence: "not_published", triggerOn: "2026-11-04", daysBehind: null, amount: null, ...over });

export const mika = { personId: "p-mika", name: "Mika", reason: null };
export const noor = { personId: "p-noor", name: "Noor", reason: null };

/** The facts a card carries: one that has them gains nothing, whatever they say. */
const FACTS = { unit_id: "unit-1", due_rule: "as the card already says" };
/** A card opened before cards carried them. */
export const BARE = { unit_id: undefined, due_rule: undefined };
export const metaFor = ({ id, stage }: Key, over: Meta = {}): Meta => ({ source: "property", must_id: id, stage, ...FACTS, ...over });

/** An open must-do card as the board holds it: Mika's, and due on DUE. */
export const openCard = (id: string, must: Key, over: Partial<Omit<OpenMustCard, "metadata">> & { metadata?: Meta } = {}) => ({
  id,
  subject_id: mustCardSubjectId(must),
  due_date: DUE as string | null,
  assignee_id: "p-mika" as string | null,
  ...over,
  metadata: metaFor(must, over.metadata),
});

/** When the closed cards below closed: Tuesday evening UTC, and Wed 11 Nov where the agency is. */
export const CLOSED_AT = "2026-11-10T18:00:00.123+00:00";

/**
 * A closed must-do card, Mika's. A person moved it there unless `bySync`: then it carries the sync's
 * mark, the same instant as completed_at though JavaScript and PostgREST spell it differently.
 */
export const closedCard = (
  id: string,
  must: Key,
  status: "done" | "not_doing",
  { bySync, metadata, ...over }: Partial<Omit<ClosedMustCard, "metadata">> & { bySync?: boolean; metadata?: Meta } = {},
) => ({
  id,
  subject_id: mustCardSubjectId(must),
  status: status as string,
  assignee_id: "p-mika" as string | null,
  completed_at: status === "done" ? CLOSED_AT : null,
  ...over,
  metadata: metaFor(must, { ...(bySync ? { sync_closed_at: "2026-11-10T18:00:00.123Z" } : {}), ...metadata }),
});
