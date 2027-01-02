"use client";

import { PersonSelect } from "@/entities/crm/client";
import type { RebillCompany } from "@/entities/reimbursements/lib/rebill-companies";

// The rebill tag on a receipt (RB.11): tick it and name the client the receipt
// is to be billed to, found by typing (prototype approved 24 Dec 2026, O1.161).
// The whole form and the form of a bank transfer with no receipt both show it.
export function RebillField({
  id,
  rebill,
  companyId,
  companies,
  onRebill,
  onCompany,
}: {
  id: string;
  rebill: boolean;
  /** Empty until a client is picked. */
  companyId: string;
  companies: RebillCompany[];
  onRebill: (rebill: boolean) => void;
  onCompany: (companyId: string) => void;
}) {
  const client = companies.find((c) => c.id === companyId)?.name;
  return (
    <div className="admin-field">
      <label className="u-row u-gap-1 u-items-center">
        <input type="checkbox" checked={rebill} onChange={(e) => onRebill(e.target.checked)} />
        Rebill to a client
      </label>
      {rebill && (
        <PersonSelect
          id={id}
          // The label replaces the button's own words for a screen reader, so it carries the picked client too.
          ariaLabel={client ? `Client to rebill: ${client}` : "Client to rebill"}
          value={companyId}
          onChange={onCompany}
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          unpickedLabel="Pick the client…"
          placeholder="Search clients…"
          noMatchLabel="No client matches"
        />
      )}
    </div>
  );
}
