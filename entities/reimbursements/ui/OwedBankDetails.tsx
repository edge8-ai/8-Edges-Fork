// Where a leaver's claims are paid (O1.159), read-only: the bank details on
// their own record, the account number shown by its last four digits only.
// They cannot change them here; the hint says who can. The full number stays
// with Finance, who pay from the payment run's own copy.
import type { BankDetails } from "../lib/own-bank-details";

/** The account number as a leaver sees it: its last four digits. */
export function maskAccount(accountNumber: string): string {
  const digits = accountNumber.replace(/\s+/g, "");
  return digits.length <= 4 ? digits : `•••• ${digits.slice(-4)}`;
}

export function OwedBankDetails({ details }: { details: BankDetails | null }) {
  return (
    <div className="u-stack u-gap-4">
      <h2 className="admin-card-title">Paid to</h2>
      {details ? (
        <dl className="u-stack u-gap-1 u-m-0">
          <div>
            <dt className="admin-label">Bank</dt>
            <dd className="u-m-0">{details.bankName}</dd>
          </div>
          <div>
            <dt className="admin-label">Account number</dt>
            <dd className="u-m-0 admin-cell-mono">{maskAccount(details.accountNumber)}</dd>
          </div>
          {details.branch && (
            <div>
              <dt className="admin-label">Branch</dt>
              <dd className="u-m-0">{details.branch}</dd>
            </div>
          )}
        </dl>
      ) : (
        <div className="admin-empty">No bank details on file.</div>
      )}
      <p className="admin-hint u-m-0">This is where Finance pays what is owed. If it is wrong, tell Finance / Accounting before the payment run.</p>
    </div>
  );
}
