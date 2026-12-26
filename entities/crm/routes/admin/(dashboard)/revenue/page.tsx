import { requirePermission } from "@/kernel/identity/access-request";
import { Suspense } from "react";
import { SurfaceLink as Link } from "@/kernel/shell/SurfaceLink";
import { PageHead } from "@/kernel/ui/PageHead";
import { MetricCard } from "@/kernel/ui/MetricCard";
import { Badge } from "@/kernel/ui/Badge";
import { formatDate } from "@/kernel/ui/format";
import { DashErrors, DashSkeleton } from "@/kernel/ui/dash/StatTile";
import { compactUsd } from "@/entities/company-os";
import { loadOverview } from "@/entities/crm/lib/revenue-metrics/overview";
import { loadTargets, periodLabelOf, periodStart, targetFor, MONEY_METRICS, PERIOD_KINDS, TARGET_LABELS, TARGET_METRICS, type PeriodKind } from "@/entities/crm/lib/revenue-metrics/targets";
import { listCoaches, summarizeCoaches } from "@/entities/crm/lib/coaches";
import { COACH_BOARD_STAGES, COACH_STAGE_LABEL } from "@/entities/crm/lib/coaches-shapes";
import { mayProp, type MayProp } from "@/kernel/identity/may-prop";
import { businessDate } from "@/kernel/config/dates";
import { approveMessage, cancelMessage, messagesAwaitingApproval } from "@/entities/campaigns";
import { logFollowUp } from "@/entities/crm/lib/follow-up-actions";
import { CloseDealsList } from "@/entities/crm/ui/CloseDealsList";
import { EmailsToApprove } from "@/entities/crm/ui/EmailsToApprove";
import { EMAIL_DRAFT_ATOMS, emailDraftsFor } from "@/entities/crm/lib/revenue-today";
import { moveDealStage } from "./deals/actions";
import { RevenueTabs } from "./RevenueTabs";
import { TargetsCard } from "./TargetsCard";

export const metadata = {
  title: "Revenue today",
  description: "Coaches first, then the client deals to close and the money, then the personal emails to approve.",
};

const DEALS_SHOWN = 6;
const COACH_STEPS_SHOWN = 6;
// The 2027 strategy's recurring revenue goal, a month.
const RECURRING_GOAL_USD = 160_000;

// The Revenue office landing. Coaches first (2026-12-11): the coach channel is
// how clients arrive in 2027, so the page opens on where each practice stands
// and what it needs next. Then clients: the deals to close and three money
// figures. Then the personal emails waiting for a yes. The tiles and charts
// this page used to carry live on the tabs above (Pipeline, Demand, Billing,
// Forecast) and on Marketing; nothing here repeats them.
export default async function RevenueOverviewPage() {
  const access = await requirePermission("crm.pipeline");
  return (
    <>
      <PageHead eyebrow="Four Offices · Revenue" title="Revenue today" sub="Coaches first, then clients. The detail is on the tabs." />
      <RevenueTabs showRange={false} />
      <Suspense fallback={<DashSkeleton cards={4} />}>
        <OverviewSection may={mayProp(access, ["crm.pipeline", ...EMAIL_DRAFT_ATOMS])} />
      </Suspense>
    </>
  );
}

/** A draft's first words, on one line: enough to know which email it is. */
function previewOf(body: string): string {
  const one = body.split(/\s+/).join(" ").trim();
  return one.length > 160 ? `${one.slice(0, 159)}…` : one;
}

async function OverviewSection({ may }: { may: MayProp }) {
  const now = new Date();
  const usd = (n: number) => compactUsd(n * 100);
  const [emails, m, targets, coaches] = await Promise.all([emailDraftsFor(may, () => messagesAwaitingApproval()), loadOverview(now), loadTargets(), listCoaches()]);
  const errors = [...(emails?.error ? [`personal emails: ${emails.error}`] : []), ...m.errors, ...targets.errors];
  const targetPeriods = PERIOD_KINDS.map((kind: PeriodKind) => ({
    kind,
    label: periodLabelOf(kind, now),
    rows: TARGET_METRICS.map((metric) => {
      const row = targetFor(targets.rows, metric, kind, now);
      return { metric, label: TARGET_LABELS[metric], money: MONEY_METRICS.has(metric), periodKind: kind, periodStart: periodStart(kind, now), amount: row?.amount ?? null, note: row?.note ?? null };
    }),
  }));

  const c = summarizeCoaches(coaches);
  // Practices in play, the ones with no next step first, then the soonest.
  const inPlay = coaches
    .filter((r) => r.shownStage !== "lead" && r.shownStage !== "lost")
    .sort((a, b) => Number(!!a.nextStep) - Number(!!b.nextStep) || (a.nextStepDate ?? "9999").localeCompare(b.nextStepDate ?? "9999"));
  const fromCoaches = coaches.flatMap((r) => r.referrals.filter((d) => d.status !== "lost").map((d) => ({ ...d, coach: r.company.name })));

  // The last complete month, so a month that has only just started does not
  // read as a collapse; in January the year has no complete month yet.
  const recurringMonth = m.revenueByMonth[m.revenueByMonth.length - 2] ?? m.revenueByMonth[m.revenueByMonth.length - 1];
  const today = businessDate(now);
  const waiting = emails?.total ?? 0;
  const sentence = [
    `${c.conversations} ${c.conversations === 1 ? "coach" : "coaches"} in play, ${c.referring} referring.`,
    m.toClose.length > 0 ? `${m.toClose.length} client ${m.toClose.length === 1 ? "deal" : "deals"} to move toward close.` : "Every open client deal has a dated next step ahead.",
    emails && waiting > 0 ? `${waiting} personal ${waiting === 1 ? "email waits" : "emails wait"} for your yes.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <DashErrors errors={errors} />
      <p className="rt-sentence">{sentence}</p>

      <section className="admin-card admin-section-card admin-home-first" aria-labelledby="rt-coach-h">
        <div className="admin-card-head">
          <h2 className="admin-card-title" id="rt-coach-h">
            1. Coaches <span className="admin-home-note">partners who refer clients, no money on these</span>
          </h2>
          <Link href="/admin/revenue/coaches" className="admin-auth-link">
            Coach Pipeline →
          </Link>
        </div>
        <div className="admin-kpi-grid u-mb-4">
          <MetricCard label="Lead list" value={c.byStage.lead.toLocaleString("en-US")} sub={`of ${c.goals.leads.toLocaleString("en-US")}`} href="/admin/revenue/coaches" />
          {COACH_BOARD_STAGES.filter((s) => s !== "lost").map((s) => (
            <MetricCard key={s} label={COACH_STAGE_LABEL[s]} value={c.byStage[s]} sub={s === "first_sale" ? `of ${c.goals.referring} referring` : undefined} href="/admin/revenue/coaches" />
          ))}
        </div>
        <div className="u-grid-2-1">
          <div>
            <h3 className="admin-list-sub">Next step with each coach</h3>
            {inPlay.length === 0 ? (
              <p className="admin-cell-muted">No coach is in play yet. Add the first on the Coach Pipeline.</p>
            ) : (
              <div className="dash-list">
                {inPlay.slice(0, COACH_STEPS_SHOWN).map((r) => (
                  <div key={r.id} className="dash-list-row">
                    <div className="dash-list-main">
                      <div className="dash-list-title">{r.company.name}</div>
                      <div className="dash-list-sub">{r.nextStep ? `${r.nextStep}${r.nextStepDate ? ` · ${formatDate(r.nextStepDate)}` : ""}` : "No next step"}</div>
                    </div>
                    <div className="dash-list-aside">
                      <Badge tone={r.shownStage === "first_sale" ? "ok" : "info"}>{COACH_STAGE_LABEL[r.shownStage]}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 className="admin-list-sub">
              Clients from coaches · {c.clientsWon} of {c.goals.clients} won
            </h3>
            {fromCoaches.length === 0 ? (
              <p className="admin-cell-muted">No referred deal yet.</p>
            ) : (
              <div className="dash-list">
                {fromCoaches.slice(0, COACH_STEPS_SHOWN).map((d) => (
                  <div key={d.id} className="dash-list-row">
                    <div className="dash-list-main">
                      <div className="dash-list-title">{d.client ?? d.title}</div>
                      <div className="dash-list-sub">from {d.coach}</div>
                    </div>
                    <div className="dash-list-aside">
                      <Badge tone={d.status === "won" ? "ok" : "info"}>{d.status === "won" ? "Won" : "Open"}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="admin-card admin-section-card" aria-labelledby="rt-close-h">
        <div className="admin-card-head">
          <h2 className="admin-card-title" id="rt-close-h">
            2. Clients <span className="admin-home-note">close these deals, closest to signing first</span>
          </h2>
          <Link href="/admin/revenue/deals" className="admin-auth-link">
            Deals →
          </Link>
        </div>
        <CloseDealsList deals={m.toClose.slice(0, DEALS_SHOWN)} actions={{ logFollowUp, moveDealStage }} today={today} wonStageId={m.wonStageId} lostStageId={m.lostStageId} may={may} />
        {m.toClose.length > DEALS_SHOWN && <p className="admin-list-sub admin-home-more">{m.toClose.length - DEALS_SHOWN} more to move on the Deals page.</p>}
        <div className="admin-kpi-grid u-mt-4">
          <MetricCard label={`Recurring revenue · ${recurringMonth?.label ?? "this month"}`} value={usd(recurringMonth?.recurring ?? 0)} sub={`of ${usd(RECURRING_GOAL_USD)} a month`} href="/admin/revenue/billing" />
          <MetricCard label="Open pipeline" value={usd(m.openPipeline)} sub={`${m.openCount} open deals · ${usd(m.openWeighted)} weighted`} href="/admin/revenue/pipeline" />
          <MetricCard label="Waiting to be paid" value={usd(m.arOutstanding)} sub="open and overdue invoices" href="/admin/revenue/invoices?status=overdue" />
        </div>
      </section>

      {emails && waiting > 0 && (
        <section className="admin-card admin-section-card" aria-labelledby="rt-email-h">
          <div className="admin-card-head">
            <h2 className="admin-card-title" id="rt-email-h">
              3. Emails to approve <span className="admin-home-note">nothing sends without your yes</span>
            </h2>
            <Link href="/admin/revenue/marketing/recurring" className="admin-auth-link">
              Email agents →
            </Link>
          </div>
          <EmailsToApprove
            emails={emails.rows.map((e) => ({ id: e.id, agentId: e.agentId, agentName: e.agentName, recipient: e.recipientName, subject: e.subject, preview: previewOf(e.bodyMd), held: e.status === "held" ? e.holdReason : null }))}
            actions={{ approve: approveMessage, skip: cancelMessage }}
            may={may}
          />
          {waiting > emails.rows.length && <p className="admin-list-sub admin-home-more">{waiting - emails.rows.length} more in the agents&rsquo; queues.</p>}
        </section>
      )}

      <details className="u-mt-4">
        <summary className="admin-list-sub">Targets for the month, quarter and year</summary>
        <div className="dash-grid u-mt-3">
          <TargetsCard periods={targetPeriods} />
        </div>
      </details>
    </>
  );
}
