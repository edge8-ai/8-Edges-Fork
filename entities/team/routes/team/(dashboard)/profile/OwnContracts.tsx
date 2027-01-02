import { LISTED_STATUS_LABEL, currentContract, listedStatus, type ContractRow } from "@/entities/org";
import { formatDate } from "@/kernel/ui/format";

// Your contracts, at the end of My details (T1.110, prototype approved
// 2026-12-22): the reader's own signed contracts, read only. Someone with none
// on file sees no card. `null` is a read that failed, which says so.
export function OwnContracts({ contracts, today }: { contracts: ContractRow[] | null; today: string }) {
  if (contracts?.length === 0) return null;
  const current = contracts && currentContract(contracts, today);
  const others = contracts?.filter((c) => c.id !== current?.id) ?? [];
  const line = (c: ContractRow) => {
    const status = listedStatus(c, current, today);
    return (
      <li key={c.id} className="pe-contract">
        <span>
          <span className="pe-contract-name">{c.filename}</span>
          <span className="pe-contract-sub">Submitted {formatDate(c.submittedAt)}</span>
        </span>
        <span className={`pe-contract-status${status === "active" ? " is-active" : ""}`}>{LISTED_STATUS_LABEL[status]}</span>
        <span className="pe-contract-dates">
          {formatDate(c.startsOn)} → {c.endsOn ? formatDate(c.endsOn) : "No end date"}
        </span>
        <a className="pe-contract-open" href={`/team/profile/contract/${c.id}`} target="_blank" rel="noopener" aria-label={`Open ${c.filename}`}>
          Open PDF
        </a>
      </li>
    );
  };
  return (
    <section className="pe-card" aria-labelledby="pe-contracts-h">
      <h2 id="pe-contracts-h" className="pe-h">Your contracts</h2>
      <p className="pe-sub">Only you and the people who manage pay can open these.</p>
      {contracts === null && <p className="pe-hint">Your contracts could not be loaded. Reload the page to try again.</p>}
      {current && (
        <div className="pe-set">
          <h3 className="pe-contract-group">Current</h3>
          <ul className="pe-contracts">{line(current)}</ul>
        </div>
      )}
      {others.length > 0 && (
        <div className="pe-set">
          <h3 className="pe-contract-group">{current ? "Earlier and later" : "On file"}</h3>
          <ul className="pe-contracts">{others.map(line)}</ul>
        </div>
      )}
    </section>
  );
}
