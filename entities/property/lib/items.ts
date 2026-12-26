// A property list's items and counts, as the views give them (property_person_items and the rest).
// The rules live in those views, so nothing here decides what is open, whose it is, which group it
// falls in, or its order: this only names the groups and adds up what the views counted. Pure, so a
// client component may import it.

/** The views' buckets. */
export type Bucket = "overdue" | "today" | "week" | "later" | "nodate" | "aged";
/** Why an item is on someone's list: it is assigned to them, or it is open on a unit they manage. */
export type Relation = "assigned" | "unit";

/** What a person can open: overdue and today together, then one group each. */
export type Group = "now" | "week" | "later" | "nodate" | "aged";

export const GROUPS: readonly Group[] = ["now", "week", "later", "nodate", "aged"];

const GROUP_BUCKETS: Record<Group, readonly Bucket[]> = {
  now: ["overdue", "today"],
  week: ["week"],
  later: ["later"],
  nodate: ["nodate"],
  aged: ["aged"],
};

export const bucketsOf = (group: Group): readonly Bucket[] => GROUP_BUCKETS[group];

export const isGroup = (v: unknown): v is Group => typeof v === "string" && (GROUPS as readonly string[]).includes(v);

/** The group a bucket belongs to. A bucket the views do not name is a drift between SQL and code: it raises, never counts as No date. */
function groupOf(bucket: Bucket): Group {
  const group = GROUPS.find((g) => GROUP_BUCKETS[g].includes(bucket));
  if (!group) throw new Error(`[property] unknown bucket "${bucket}" from the property views`);
  return group;
}

export type GroupCounts = Record<Group, number> & { overdue: number; today: number; total: number };

export const emptyCounts = (): GroupCounts => ({ now: 0, week: 0, later: 0, nodate: 0, aged: 0, overdue: 0, today: 0, total: 0 });

/** Adds n items of one bucket to a set of counts. A negative n takes them out again. */
export function addTo(counts: GroupCounts, bucket: Bucket, n: number): void {
  counts[groupOf(bucket)] += n;
  if (bucket === "overdue") counts.overdue += n;
  if (bucket === "today") counts.today += n;
  counts.total += n;
}

export type PersonCounts = GroupCounts & Record<Relation, number>;

export type PropertyItem = {
  id: string;
  kind: string;
  sourceId: string;
  unitId: string | null;
  title: string;
  address: string | null;
  date: string | null;
  dateKind: string;
  bucket: Bucket;
  daysLate: number | null;
  /** Who it is assigned to: a name, "unlisted" for a login the property system no longer lists, or null for nobody. */
  assignee: { name: string } | "unlisted" | null;
  legalSafety: boolean;
  moneyAtRisk: number | null;
  tag: string | null;
  /** The day a parked item comes back, or null when it is not parked. A person's list only. */
  parkedUntil: string | null;
  /** Rent behind by the agency's own number of days or more: first on the page as well as first in its list. */
  arrearsDue: boolean;
};

/** An item as the views return it. `relation` and `parked_until` are a person's list's only. */
export type ItemRow = {
  item_id: string;
  kind: string;
  source_id: string;
  unit_id: string | null;
  title: string;
  address_text: string | null;
  item_date: string | null;
  date_kind: string;
  bucket: Bucket;
  days_late: number | null;
  assignee_id: string | null;
  assignee_name: string | null;
  legal_safety: boolean | null;
  money_at_risk: number | string | null;
  tag: string | null;
  arrears_due: boolean | null;
  relation?: Relation;
  parked_until?: string | null;
};

export const ITEM_COLUMNS =
  "item_id, kind, source_id, unit_id, title, address_text, item_date, date_kind, bucket, days_late, assignee_id, assignee_name, legal_safety, money_at_risk, tag, arrears_due";

export function toItem(r: ItemRow): PropertyItem {
  return {
    id: r.item_id,
    kind: r.kind,
    sourceId: r.source_id,
    unitId: r.unit_id,
    title: r.title,
    address: r.address_text,
    date: r.item_date,
    dateKind: r.date_kind,
    bucket: r.bucket,
    daysLate: r.days_late,
    assignee: r.assignee_name ? { name: r.assignee_name } : r.assignee_id ? "unlisted" : null,
    legalSafety: r.legal_safety === true,
    moneyAtRisk: r.money_at_risk === null ? null : Number(r.money_at_risk),
    tag: r.tag,
    parkedUntil: r.parked_until ?? null,
    arrearsDue: r.arrears_due === true,
  };
}
