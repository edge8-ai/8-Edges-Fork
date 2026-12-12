import { requirePermission } from "@/kernel/identity/access-request";
import { mayProp } from "@/kernel/identity/may-prop";
import { PageHead } from "@/kernel/ui/PageHead";
import { MetricCard } from "@/kernel/ui/MetricCard";
import { ViewToggle } from "@/kernel/ui/ViewToggle";
import { ExternalLink } from "@/kernel/ui/ExternalLink";
import { listCoaches, summarizeCoaches } from "@/entities/crm/lib/coaches";
import { COACH_SOURCE_LABEL } from "@/entities/crm/lib/coaches-shapes";
import { CoachBoard } from "./CoachBoard";
import { AddCoachForm, MoveToQualify } from "./CoachControls";

export const metadata = {
  title: "Coach Pipeline",
  description: "Coaching practices that refer clients to us, from the lead list to their first sale.",
};

// The coach channel (2027 strategy): business coaches write their clients'
// plans, and we become the AI page in them. A coach is a partner, not a buyer,
// so nothing on this page is a deal or carries an amount. The tiles are the
// channel's scoreboard, counted from the rows below against the year's goals.
export default async function CoachPipelinePage() {
  const access = await requirePermission("crm.pipeline");
  const coaches = await listCoaches();
  const s = summarizeCoaches(coaches);
  const may = mayProp(access, ["crm.pipeline"]);
  const leads = coaches.filter((c) => c.shownStage === "lead");
  const onBoard = coaches.length - leads.length;

  return (
    <>
      <PageHead eyebrow="Revenue" title="Coach Pipeline" sub="Coaching practices that refer clients to us. A coach is a partner, so nothing here counts as a deal or toward revenue." />

      <div className="admin-kpi-grid u-mb-5">
        <MetricCard label="Lead list" value={s.byStage.lead.toLocaleString("en-US")} sub={`of ${s.goals.leads.toLocaleString("en-US")} coaches to list`} />
        <MetricCard label="Conversations" value={s.conversations} sub={`of ${s.goals.conversations} this year`} />
        <MetricCard label="System built" value={s.systemsBuilt} sub={`of ${s.goals.systemsBuilt} practices`} />
        <MetricCard label="Coaches referring" value={s.referring} sub={`of ${s.goals.referring}, at First Sale`} />
        <MetricCard label="Clients from coaches" value={s.clientsWon} sub={`of ${s.goals.clients} · US$${s.wonUsd.toLocaleString("en-US")} won`} />
      </div>

      <AddCoachForm may={may} />

      <ViewToggle
        views={[
          { key: "pipeline", label: `Pipeline (${onBoard})`, content: <CoachBoard coaches={coaches} may={may} /> },
          {
            key: "leads",
            label: `Lead list (${leads.length.toLocaleString("en-US")})`,
            content: (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Practice</th>
                      <th>Lead coach</th>
                      <th>Framework</th>
                      <th>Network</th>
                      <th>Area served</th>
                      <th>Coaches</th>
                      <th>Source</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {leads.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="admin-cell-muted u-p-5 u-center-text">
                          No coaches on the lead list yet.
                        </td>
                      </tr>
                    ) : (
                      leads.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <span className="admin-cell-strong">{c.company.name}</span>
                            {c.company.website && (
                              <div className="admin-cell-muted">
                                <ExternalLink href={`https://${c.company.website.replace(/^https?:\/\//i, "")}`}>{c.company.website.replace(/^https?:\/\//i, "")}</ExternalLink>
                              </div>
                            )}
                          </td>
                          <td>{c.leadCoach?.name ?? ""}</td>
                          <td>{c.framework ?? ""}</td>
                          <td>{c.network ?? ""}</td>
                          <td>{c.areaServed ?? ""}</td>
                          <td>{c.coachCount ?? ""}</td>
                          <td>{c.source ? COACH_SOURCE_LABEL[c.source] : ""}</td>
                          <td>
                            <MoveToQualify id={c.id} may={may} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ),
          },
        ]}
      />
    </>
  );
}
