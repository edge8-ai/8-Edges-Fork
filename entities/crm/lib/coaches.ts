import { companyOs } from "@/kernel/data/supabase";
import { mustRows } from "@/kernel/data/read";
import { NAME_COLUMNS, personName, type NamedPerson } from "@/kernel/config/people-name";
import { COACH_GOALS, COACH_STAGES, effectiveCoachStage, type CoachSource, type CoachStage, type CoachTerms } from "./coaches-shapes";

// Reads of company_os.coach_profiles, the coach channel's record: one row per
// coaching practice. What a practice has referred is not stored on its row; it
// is read here from the sales deals that name the practice as their referrer,
// so the Coach Pipeline and the Deals board can never disagree about it.

export type CoachReferral = {
  id: string;
  title: string;
  client: string | null;
  status: "open" | "won" | "lost";
  usd: number | null;
  referredBy: string | null;
};

export type CoachRow = {
  id: string;
  /** The stage as stored. `shownStage` is what the page draws. */
  stage: CoachStage;
  shownStage: CoachStage;
  stageChangedAt: string;
  lostReason: string | null;
  source: CoachSource | null;
  framework: string | null;
  network: string | null;
  areaServed: string | null;
  coachCount: number | null;
  activeClients: number | null;
  clientProfile: string | null;
  engagementModel: string | null;
  tools: string | null;
  aiStance: string | null;
  audience: string | null;
  terms: CoachTerms | null;
  systemBuilt: boolean;
  aiOfficerCertified: boolean;
  nextStep: string | null;
  nextStepDate: string | null;
  notes: string | null;
  company: { id: string; name: string; website: string | null; country: string | null };
  leadCoach: { id: string; name: string } | null;
  referrals: CoachReferral[];
  referred: number;
  won: number;
  wonUsd: number;
};

type Company = { id: string; name: string | null; website_url: string | null; country: string | null };
type Person = NamedPerson & { id: string };

function one<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

const COLUMNS = `id, stage, stage_changed_at, lost_reason, source, framework, network, area_served, coach_count, active_clients, client_profile, engagement_model, tools, ai_stance, audience, terms, system_built, ai_officer_certified, next_step, next_step_date, notes, company:companies!coach_profiles_company_id_fkey(id, name, website_url, country), lead:people!coach_profiles_primary_person_id_fkey(id, ${NAME_COLUMNS})` as const;

// Every live referred deal, by the practice that referred it. Read by "has a
// referrer" and not by a list of practices: referred deals are few and the
// lead list is a thousand ids long.
async function referralsByPractice(): Promise<Map<string, CoachReferral[]>> {
  const byPractice = new Map<string, CoachReferral[]>();
  const deals = mustRows(
    await companyOs
      .from("deals")
      .select(`id, title, status, amount_usd_cents, referrer_company_id, client:companies!deals_company_id_fkey(name), referrer:people!deals_referrer_id_fkey(${NAME_COLUMNS})`)
      .not("referrer_company_id", "is", null)
      .is("archived_at", null)
      .order("created_at", { ascending: false }),
    "[crm/coaches] referred deals",
  );
  for (const d of deals) {
    if (!d.referrer_company_id) continue;
    const client = one(d.client as { name: string | null } | { name: string | null }[] | null);
    const referrer = one(d.referrer as NamedPerson | NamedPerson[] | null);
    const list = byPractice.get(d.referrer_company_id) ?? [];
    list.push({
      id: d.id,
      title: d.title,
      client: client?.name ?? null,
      status: d.status === "won" || d.status === "lost" ? d.status : "open",
      usd: d.amount_usd_cents == null ? null : Math.round(d.amount_usd_cents / 100),
      referredBy: referrer ? personName(referrer) : null,
    });
    byPractice.set(d.referrer_company_id, list);
  }
  return byPractice;
}

/** Every live coach profile with what its practice has referred, lead list included. */
export async function listCoaches(): Promise<CoachRow[]> {
  const rows = mustRows(
    await companyOs.from("coach_profiles").select(COLUMNS).is("archived_at", null).order("stage_changed_at", { ascending: false }),
    "[crm/coaches] coach_profiles",
  );
  const companies = rows.map((r) => one(r.company as Company | Company[] | null));
  const referrals = rows.length ? await referralsByPractice() : new Map<string, CoachReferral[]>();
  return rows.flatMap((r, i) => {
    const company = companies[i];
    if (!company) return [];
    const lead = one(r.lead as Person | Person[] | null);
    const referred = referrals.get(company.id) ?? [];
    const won = referred.filter((d) => d.status === "won");
    const stage = r.stage as CoachStage;
    return [
      {
        id: r.id,
        stage,
        shownStage: effectiveCoachStage(stage, won.length),
        stageChangedAt: r.stage_changed_at,
        lostReason: r.lost_reason,
        source: r.source as CoachSource | null,
        framework: r.framework,
        network: r.network,
        areaServed: r.area_served,
        coachCount: r.coach_count,
        activeClients: r.active_clients,
        clientProfile: r.client_profile,
        engagementModel: r.engagement_model,
        tools: r.tools,
        aiStance: r.ai_stance,
        audience: r.audience,
        terms: r.terms as CoachTerms | null,
        systemBuilt: r.system_built,
        aiOfficerCertified: r.ai_officer_certified,
        nextStep: r.next_step,
        nextStepDate: r.next_step_date,
        notes: r.notes,
        company: { id: company.id, name: company.name ?? "Unnamed practice", website: company.website_url, country: company.country },
        leadCoach: lead ? { id: lead.id, name: personName(lead) } : null,
        referrals: referred,
        referred: referred.length,
        won: won.length,
        wonUsd: won.reduce((n, d) => n + (d.usd ?? 0), 0),
      },
    ];
  });
}

export type CoachSummary = {
  byStage: Record<CoachStage, number>;
  /** Practices past the lead list and not lost: a conversation has happened. */
  conversations: number;
  systemsBuilt: number;
  referring: number;
  clientsWon: number;
  wonUsd: number;
  goals: typeof COACH_GOALS;
};

/** The scoreboard, from the rows the page already read. */
export function summarizeCoaches(rows: CoachRow[]): CoachSummary {
  const byStage = Object.fromEntries(COACH_STAGES.map((s) => [s, 0])) as Record<CoachStage, number>;
  for (const r of rows) byStage[r.shownStage] += 1;
  return {
    byStage,
    conversations: rows.filter((r) => r.shownStage !== "lead" && r.shownStage !== "lost").length,
    systemsBuilt: rows.filter((r) => r.systemBuilt).length,
    referring: byStage.first_sale,
    clientsWon: rows.reduce((n, r) => n + r.won, 0),
    wonUsd: rows.reduce((n, r) => n + r.wonUsd, 0),
    goals: COACH_GOALS,
  };
}
