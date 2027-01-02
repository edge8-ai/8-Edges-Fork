import { mustPages, mustRows } from "@/kernel/data/read";
import type { Limits } from "../lib/scorecard";
import { changedSharply, ruleOrder, settingsProblem, stateCounts, type RuleKey, type StateCounts } from "../lib/rules";
import { RULE_COUNT_CHECK, RULE_SETTINGS_CHECK, readLastBeforeToday, type CheckRow } from "./checks";
import { propertyDb } from "./db";
import { readPods } from "./must";

type Rule = {
  rule_key: RuleKey;
  version: number;
  status: "shadow" | "live";
  title: string;
  /** What the rule does, in plain words. */
  plain: string;
  settings: Record<string, unknown>;
  sources: { part: string; kind: string; setting: string; source: string }[];
};

/** Every rule as it stands (one version each): the retired versions stay as history. */
export async function readRules(): Promise<Rule[]> {
  const rows = mustRows(
    await propertyDb.from("property_rules").select("rule_key, version, status, title, plain, settings, sources").in("status", ["shadow", "live"]),
    "[property] the rules",
  ) as Rule[];
  return rows.sort((a, b) => ruleOrder(a.rule_key, b.rule_key));
}

export type RuleHealth = Rule & {
  /** How many it finds today, by state. */
  today: StateCounts;
  /** What is wrong with its settings, or null when it can run. */
  problem: string | null;
};

/** Each rule with its count today and whether it can run. */
export async function readRuleHealth(): Promise<RuleHealth[]> {
  const [rules, counts] = await Promise.all([
    readRules(),
    propertyDb
      .from("property_must_team_counts")
      .select("rule_key, rule_version, state, n")
      .then((r) => mustRows(r, "[property] the rules' counts") as { rule_key: string; rule_version: number; state: string; n: number }[]),
  ]);
  return rules.map((rule) => ({
    ...rule,
    today: stateCounts(counts.filter((c) => c.rule_key === rule.rule_key && c.rule_version === rule.version)),
    problem: settingsProblem(rule.rule_key, rule.settings),
  }));
}

/** What the rules add to the lists' own checks: whether each can run, and its count today against the last one before today. */
export async function ruleChecks(day: Pick<Limits, "today" | "zone">): Promise<CheckRow[]> {
  const [health, last] = await Promise.all([readRuleHealth(), readLastBeforeToday(RULE_COUNT_CHECK, day)]);
  return health.flatMap((h) => {
    const previous = last.get(h.rule_key) ?? null;
    return [
      { check_key: RULE_COUNT_CHECK, scope: h.rule_key, expected: previous, actual: h.today.due, ok: !changedSharply(previous, h.today.due), detail: { ...h.today, status: h.status } },
      { check_key: RULE_SETTINGS_CHECK, scope: h.rule_key, expected: 0, actual: h.problem ? 1 : 0, ok: h.problem === null, detail: h.problem ? { problem: h.problem } : {} },
    ];
  });
}

export type RulesPage = {
  rules: RuleHealth[];
  /** The smaller groups people cover for each other in, and how many are in each. */
  pods: { pod: string; people: number }[];
  /** What the agency said about each of its groups in the property system. */
  groups: { name: string; kind: "team" | "pod" | "none"; label: string | null; is_backstop: boolean }[];
  /** Why two logins count as one person, or why one is shared. */
  logins: { kind: "shared" | "alias"; note: string }[];
};

/** Everything the lists take for granted, in one place, so an agency can see it and put it right. */
export async function readRulesPage(): Promise<RulesPage> {
  const [rules, pods, groups, logins] = await Promise.all([
    readRuleHealth(),
    readPods(),
    propertyDb
      .from("property_groups")
      .select("name, kind, label, is_backstop")
      .order("position")
      .order("name")
      .then((r) => mustRows(r, "[property] the agency's groups") as RulesPage["groups"]),
    mustPages<RulesPage["logins"][number]>("[property] logins that share a list", (from, to) =>
      propertyDb.from("property_member_links").select("kind, note").order("member_id").range(from, to),
    ),
  ]);
  const sizes = new Map<string, number>();
  for (const p of pods) sizes.set(p.pod, (sizes.get(p.pod) ?? 0) + 1);
  return { rules, pods: [...sizes].map(([pod, people]) => ({ pod, people })), groups, logins };
}
