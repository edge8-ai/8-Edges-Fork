// The client's recent status reports as plain text, for the coaching summary
// that drafts an engineer's FAST goal from their 1-1 (T2.134). The goal should
// come from the client's feedback and the results of the work the engineer
// drives, and these reports are where Edge8 writes both down every week.
//
// What leaves this entity is text for one model call whose output is coach-tier
// only (coaching_one_on_ones.goal_draft, never selected for the member). The
// reports are internal since Z.12.1 (nothing is released to the client), so the
// read widens nothing a client sees; it lets a coach's draft quote them.
import { clientStatusDraftOutput } from "./draft";
import { reportsOfCompany, type StatusReport } from "./store";

// Four weeks: about two 1-1 cycles of a biweekly rhythm, so the draft reads
// what happened since the last goal conversation and the cycle before it.
export const STATUS_WEEKS_FOR_COACHING = 4;
const MAX_REPORT_CHARS = 3000;

type CoachedCompany = { id: string; name: string | null };

function plainText(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/**
 * One report as text: the page a person edited when there is one, since that
 * is what Edge8 stands behind, otherwise the model's draft. Null for a report
 * with neither (still gathering, or failed).
 */
export function statusReportText(companyName: string | null, report: Pick<StatusReport, "week" | "aiDraft" | "bodyHtml" | "editedAt">): string | null {
  let body: string | null = null;
  if (report.editedAt && report.bodyHtml?.trim()) {
    body = plainText(report.bodyHtml);
  } else {
    const parsed = clientStatusDraftOutput.safeParse(report.aiDraft);
    if (parsed.success) {
      const d = parsed.data;
      const lines = (label: string, items: { line: string }[]) =>
        items.length > 0 ? `${label}: ${items.map((i) => i.line.trim()).filter(Boolean).join("; ")}` : null;
      body = [
        d.summary.trim() ? `Summary: ${d.summary.trim()}` : null,
        lines("Shipped", d.shipped),
        lines("In progress", d.inProgress),
        lines("Next", d.next),
        lines("Waiting on the client", d.needsFromClient),
      ]
        .filter(Boolean)
        .join("\n");
    }
  }
  if (!body?.trim()) return null;
  const clipped = body.length > MAX_REPORT_CHARS ? `${body.slice(0, MAX_REPORT_CHARS - 1).trimEnd()}…` : body;
  const name = (companyName ?? "client").replace(/"/g, "'");
  return `<status_report client="${name}" week="${report.week}">\n${clipped}\n</status_report>`;
}

/**
 * The last few weeks' reports of each company, newest first, as one block.
 * "" when no company has a report with text. A failed read throws: the caller
 * decides how a draft without the client's side reads.
 */
export async function statusReportsForCoaching(companies: readonly CoachedCompany[]): Promise<string> {
  const blocks = await Promise.all(
    companies.map(async (c) => {
      const reports = await reportsOfCompany(c.id, STATUS_WEEKS_FOR_COACHING);
      return reports.map((r) => statusReportText(c.name, r)).filter((t): t is string => t !== null);
    }),
  );
  return blocks.flat().join("\n\n");
}
