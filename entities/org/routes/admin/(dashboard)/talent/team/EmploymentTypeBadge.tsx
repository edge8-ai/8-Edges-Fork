import { Badge } from "@/kernel/ui/Badge";
import { humanize } from "@/kernel/ui/format";

// Contractors get a distinct (pink) badge so they stand out from staff. The
// Team page's tabs share it.
export function EmploymentTypeBadge({ type }: { type: string | null }) {
  if (!type) return <span className="admin-cell-muted">—</span>;
  return <Badge tone={type === "contract" ? "pink" : "neutral"}>{humanize(type)}</Badge>;
}
