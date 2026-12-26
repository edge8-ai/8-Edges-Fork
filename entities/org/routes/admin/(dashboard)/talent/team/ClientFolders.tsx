"use client";

import { useState } from "react";
import type { ClientPlacement } from "@/entities/contacts/client";
import { formatDate } from "@/kernel/ui/format";
import { AtsPerson } from "@/kernel/ui/talent";
import { EmploymentTypeBadge } from "./EmploymentTypeBadge";
import { TeamShelfRow, type TeamShelfRowData } from "./TeamShelf";
import {
  clientFolders,
  folderCount,
  isOpen,
  searchFor,
  setAllFolders,
  shownFolders,
  startState,
  toggleFolder,
} from "./client-folders";

// The Team page's Clients tab (T1.113): one folder per client, which opens to
// the people placed there. A person row opens the same shelf as every other
// tab. The whole list is already here, so the search filters in the browser.

const HEADERS = ["Name", "Employee #", "Role with the client", "Type", "Since"];
const dash = <span className="admin-cell-muted">—</span>;

export function ClientFolders({
  placements,
  members,
}: {
  placements: ClientPlacement[];
  /** The shelf record of each placed member, by team member id. */
  members: Record<string, TeamShelfRowData>;
}) {
  const folders = clientFolders(placements);
  const [state, setState] = useState(() => startState(folders));
  const shown = shownFolders(folders, state);
  const allOpen = shown.length > 0 && shown.every((f) => isOpen(state, f.id));

  return (
    <div>
      {folders.length > 0 && (
        <div className="admin-toolbar">
          <div className="admin-search">
            <svg className="admin-search-icon" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              value={state.query}
              onChange={(e) => setState(searchFor(state, e.target.value))}
              placeholder="Search by name or client…"
              aria-label="Search by name or client"
            />
            {state.query && (
              <button type="button" className="admin-search-clear" aria-label="Clear search" onClick={() => setState(searchFor(state, ""))}>
                <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
          <button
            type="button"
            className="admin-btn admin-btn--sm admin-btn--ghost"
            disabled={shown.length === 0}
            onClick={() => setState(setAllFolders(state, shown.map((f) => f.id), !allOpen))}
          >
            {allOpen ? "Close all" : "Open all"}
          </button>
        </div>
      )}

      <div className="admin-table-wrap">
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                {HEADERS.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            {shown.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={HEADERS.length}>
                    <div className="admin-empty">{folders.length === 0 ? "Nobody is placed with a client yet." : "No people or clients match."}</div>
                  </td>
                </tr>
              </tbody>
            )}
            {shown.map((folder) => (
              <Folder
                key={folder.id}
                id={folder.id}
                name={folder.name}
                count={folderCount(folder)}
                people={folder.people}
                members={members}
                open={isOpen(state, folder.id)}
                onToggle={() => setState(toggleFolder(state, folder.id))}
              />
            ))}
          </table>
        </div>
      </div>
    </div>
  );
}

function Folder({
  id,
  name,
  count,
  people,
  members,
  open,
  onToggle,
}: {
  id: string;
  name: string;
  count: string;
  people: ClientPlacement[];
  members: Record<string, TeamShelfRowData>;
  open: boolean;
  onToggle: () => void;
}) {
  const rowsId = `client-folder-${id}`;
  return (
    <>
      <tbody>
        <tr className="admin-table-group-row">
          <td colSpan={HEADERS.length}>
            <button type="button" className="ats-folder" aria-expanded={open} aria-controls={rowsId} onClick={onToggle}>
              <svg className={`ats-folder-chev${open ? " is-open" : ""}`} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6l6 6-6 6" />
              </svg>
              <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7.5a2 2 0 0 1 2-2h4l2 2.2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
              <span className="ats-folder-name">{name}</span>
              <span>{count}</span>
            </button>
          </td>
        </tr>
      </tbody>
      {/* Hidden rather than left out, so aria-controls always names an element. */}
      <tbody id={rowsId} hidden={!open}>
        {people.map((p) => {
          const member = members[p.team_member_id];
          const cells = (
            <>
              <td>
                <AtsPerson name={p.name} />
              </td>
              <td>{p.employee_number ? <span className="admin-cell-mono">{p.employee_number}</span> : dash}</td>
              {/* A placement that names no role shows the person's own title. */}
              <td>{p.role || member?.position_title || dash}</td>
              <td>
                <EmploymentTypeBadge type={p.employment_type} />
              </td>
              <td>{p.start_date ? formatDate(p.start_date) : dash}</td>
            </>
          );
          return member ? (
            <TeamShelfRow key={p.team_member_id} row={member}>
              {cells}
            </TeamShelfRow>
          ) : (
            <tr key={p.team_member_id}>{cells}</tr>
          );
        })}
      </tbody>
    </>
  );
}
