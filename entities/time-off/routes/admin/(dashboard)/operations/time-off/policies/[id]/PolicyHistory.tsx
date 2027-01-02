import { BUSINESS_TIME_ZONE, zonedClock } from "@/kernel/config/dates";
import { formatDate } from "@/kernel/ui/format";
import { listPolicyEdits, type PolicyEdit } from "@/entities/time-off/lib/policy-edit";

// Who edited a policy that approves itself, what they changed and how many
// balances it moved (O1.175), from the audit log.
export async function PolicyHistory({ policyId }: { policyId: string }) {
  const read = await listPolicyEdits(policyId).catch((err) => {
    console.error("[time-off] policy history read failed:", err instanceof Error ? err.message : err);
    return null;
  });

  return (
    <div className="admin-card admin-section-card u-mt-4">
      <h2 className="admin-card-title">Edit history</h2>
      {read === null ? (
        <p className="admin-cell-muted">The history could not be read. Reload to try again.</p>
      ) : read.edits.length === 0 ? (
        <p className="admin-cell-muted">No edits recorded yet. Every edit from now on is listed here.</p>
      ) : (
        <>
          <EditsTable edits={read.edits} />
          {read.hasMore && <p className="admin-cell-muted u-mt-2">Showing the latest {read.edits.length} edits.</p>}
        </>
      )}
    </div>
  );
}

function EditsTable({ edits }: { edits: PolicyEdit[] }) {
  return (
    <div className="admin-table-wrap admin-table-wrap--flat">
      <table className="admin-table admin-table--phone">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What changed</th>
            <th>Balances changed</th>
          </tr>
        </thead>
        <tbody>
          {edits.map((e) => (
            <tr key={e.id}>
              <td data-label="When">{formatDate(e.at)}, {zonedClock(e.at, BUSINESS_TIME_ZONE).time}</td>
              <td data-label="Who">{e.who}</td>
              <td className="admin-cell-phone-title">
                {e.changes.map((c) => (
                  <div key={c.label}>{c.label}: {c.from === null ? c.to : `${c.from} → ${c.to}`}</div>
                ))}
              </td>
              <td data-label="Balances">{e.balances}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
