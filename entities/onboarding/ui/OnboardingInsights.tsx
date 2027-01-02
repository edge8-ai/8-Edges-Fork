import Link from "next/link";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate, humanize } from "@/kernel/ui/format";
import { AtsPerson, AtsSectionHead } from "@/kernel/ui/talent";
import { leavingReasonLabel } from "@/kernel/identity/leaving-reason";
import type { HiringOutcomes, ProbationExit } from "@/entities/onboarding/lib/outcomes";
import { LostRow, type SaveTerminationNote } from "@/entities/onboarding/ui/LostRow";

// What the Onboarding screen adds around the board: how the year's hires turned
// out, probation decisions that are due, and who left before probation ended.
// The first is counts only, for anyone who may open the page. The other two are
// about named people, and the page passes each only what its reader may see: the
// reader in lib/outcomes.ts leaves names and reasons out for someone without the
// team's records, so nothing here has them to show. Contractors are in none of
// the probation figures: they have no probation (18 Dec 2026).

/** The page's headline: how the last twelve months of hires turned out, in one sentence. */
export function turnoutSentence({ hires, lost }: Pick<HiringOutcomes, "hires" | "lost">): string {
  return hires === 0 ? "No employees were hired." : `${lost} of ${hires} hires left before probation ended.`;
}

/**
 * The two sides of the page's headline, then how many people left this year.
 * Every share is of all the hires, as the headline is, so the line adds up
 * while somebody is still on probation. With no hires there are no sides to
 * show, and the headline has already said so.
 */
export function HiresOverview({ outcomes, year }: { outcomes: Omit<HiringOutcomes, "exits">; year: string }) {
  const { hires, lost, stayed, onProbation, leftThisYear } = outcomes;
  const share = (n: number) => `(${Math.round((n / hires) * 100)}%)`;
  return (
    <>
      {hires > 0 && (
        <section className="admin-card admin-section-card ats-turnout" aria-label="How the last 12 months of hires turned out">
          <ul className="ats-turnout-split">
            <li className={lost ? "is-left" : undefined}><b>{lost} left</b> during probation {share(lost)}</li>
            <li className="is-stayed"><b>{stayed} stayed</b> past probation {share(stayed)}</li>
            {onProbation > 0 && <li><b>{onProbation} still</b> on probation {share(onProbation)}</li>}
          </ul>
        </section>
      )}
      <section className="admin-card admin-section-card ats-figure" aria-label={`People who left in ${year}`}>
        <h2>People who left in {year}</h2>
        <b>{leftThisYear}</b>
        <p>by recorded last day</p>
      </section>
    </>
  );
}

export type DecisionDue = {
  teamMemberId: string;
  name: string;
  position: string | null;
  managerName: string | null;
  endsOn: string | null;
  daysLeft: number | null;
  /** A decision already recorded on the onboarding record, if any. */
  decision: string | null;
  day8Answered: boolean;
  day8Score: number | null;
};

// How soon a decision reads as due: the window managers are nudged in.
const DUE_WINDOW_DAYS = 14;

function dueBadge(d: DecisionDue) {
  if (d.decision) return <Badge tone={d.decision === "terminate" ? "err" : "ok"}>{humanize(d.decision)} recorded</Badge>;
  if (d.daysLeft === null) return <Badge tone="neutral">No end date</Badge>;
  const on = d.endsOn ? formatDate(d.endsOn) : "";
  if (d.daysLeft < 0) return <Badge tone="err">Overdue by {Math.abs(d.daysLeft)} days</Badge>;
  return <Badge tone={d.daysLeft <= DUE_WINDOW_DAYS ? "warn" : "neutral"}>Due {on}, in {d.daysLeft} day{d.daysLeft === 1 ? "" : "s"}</Badge>;
}

/** Everyone on probation, soonest decision first: what the Probation screen used to list. */
export function DecisionsDue({ rows }: { rows: DecisionDue[] }) {
  // Nothing to decide takes one line, so the section only grows when it asks for something.
  if (rows.length === 0) {
    return (
      <section className="admin-card admin-section-card ats-clear" aria-label="Probation decisions">
        <span className="ats-clear-tick" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        </span>
        <div className="u-min-0">
          <h2>No probation decisions waiting</h2>
          <p>Nobody is on probation right now. Contractors are not listed here.</p>
        </div>
      </section>
    );
  }
  const due = rows.filter((r) => !r.decision && r.daysLeft !== null && r.daysLeft <= DUE_WINDOW_DAYS).length;
  return (
    <section className="admin-card admin-section-card" aria-label="Probation decisions">
      <AtsSectionHead
        k="Waiting on a decision"
        title="Probation decisions"
        aside={due > 0 ? <Badge tone="warn">{due} due in {DUE_WINDOW_DAYS} days</Badge> : undefined}
      />
      <ul className="ats-cands">
        {rows.map((r) => (
          <li key={r.teamMemberId} className="ats-row">
            <Link href={`/admin/talent/team/${r.teamMemberId}`} className="ats-row-main">
              <AtsPerson name={r.name} meta={[r.position, r.managerName ? `manager ${r.managerName}` : null].filter(Boolean).join(" · ")} />
            </Link>
            <span className="ats-cand-status">
              {dueBadge(r)}
              <Badge tone={r.day8Answered ? "neutral" : "warn"}>{r.day8Score != null ? `Day 8: ${r.day8Score} of 5` : r.day8Answered ? "Day 8: answered" : "Day 8: no answer"}</Badge>
            </span>
            <Link href={`/admin/talent/reviews?subject=${r.teamMemberId}`} className="admin-btn admin-btn--sm">
              Open review
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Who left before probation ended, and what their onboarding looked like. Each
 * row carries talent's comment on why they left, editable in place. The Day 8
 * score is not here: it is for reviewing people who are still on the team.
 */
export function ProbationExits({ exits, hires, onSaveNote }: { exits: ProbationExit[]; hires: number; onSaveNote: SaveTerminationNote }) {
  return (
    <section className="admin-card admin-section-card" aria-label="Lost in probation">
      <AtsSectionHead
        k="Lost in probation · last 12 months"
        title="Who we lost, and what their onboarding looked like"
        aside={<Badge tone={exits.length ? "err" : "ok"}>{exits.length} of {hires} hires</Badge>}
      />
      {exits.length === 0 ? (
        <p className="admin-empty">No one who started in the last 12 months has left during probation.</p>
      ) : (
        <ul className="ats-cands">
          {exits.map((x) => (
            <LostRow
              key={x.teamMemberId}
              teamMemberId={x.teamMemberId}
              name={x.name}
              meta={[x.endDate ? `Left ${formatDate(x.endDate)}` : "no last day recorded", x.dayLeft != null ? `day ${x.dayLeft}` : null].filter(Boolean).join(" · ")}
              note={x.note}
              onSave={onSaveNote}
              status={
                <>
                  <Badge tone="neutral">{leavingReasonLabel(x.reason) ?? "No reason recorded"}</Badge>
                  {x.hadRecord ? (
                    <Badge tone={x.hadPlan ? "neutral" : "warn"}>{x.hadPlan ? "Had a plan" : "No plan"}</Badge>
                  ) : (
                    <Badge tone="warn">No onboarding record</Badge>
                  )}
                </>
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}
