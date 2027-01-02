import { Badge } from "@/kernel/ui/Badge";
import { formatDate } from "@/kernel/ui/format";
import { LISTED_STATUS_LABEL, listedStatus, type ContractRow } from "@/entities/org/lib/contracts-shared";

const STATUS_TONE = { active: "ok", ended: "neutral", upcoming: "info", replaced: "neutral" } as const;

// Every contract on file, with the day it was submitted (T1.110).
export function ContractsTable({
  contracts,
  current,
  today,
  hrefOf,
  busy,
  onEdit,
}: {
  contracts: ContractRow[];
  current: ContractRow | null;
  today: string;
  hrefOf: (c: ContractRow) => string;
  /** An upload or a save is under way, so no other contract may be opened to edit. */
  busy: boolean;
  onEdit: (c: ContractRow) => void;
}) {
  return (
    <div className="admin-table-wrap">
      <table className="admin-table admin-contracts">
        <thead>
          <tr>
            <th>File</th>
            <th>Start</th>
            <th>End</th>
            <th>Status</th>
            <th aria-label="Edit" />
          </tr>
        </thead>
        <tbody>
          {contracts.map((c) => {
            const status = listedStatus(c, current, today);
            return (
              // A click anywhere on the row opens the PDF; the file name is the link a keyboard reaches.
              <tr key={c.id} className="is-clickable" onClick={() => window.open(hrefOf(c), "_blank", "noopener")}>
                <td>
                  <a className="admin-contracts-file" href={hrefOf(c)} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>
                    {c.filename}
                  </a>
                  <div className="admin-list-sub">Submitted {formatDate(c.submittedAt)}</div>
                </td>
                <td className="admin-contracts-date">{formatDate(c.startsOn)}</td>
                <td className="admin-contracts-date">{c.endsOn ? formatDate(c.endsOn) : <span className="admin-cell-muted">No end date</span>}</td>
                <td>
                  <Badge tone={STATUS_TONE[status]}>{LISTED_STATUS_LABEL[status]}</Badge>
                </td>
                <td>
                  <button
                    type="button"
                    className="admin-btn admin-btn--sm"
                    aria-label={`Edit ${c.filename}`}
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(c);
                    }}
                  >
                    Edit
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
