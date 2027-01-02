"use client";

import { PersonSelect } from "@/entities/crm/client";
import { LEAVE_TYPE_LABEL, recordableLeaveTypes, type LeaveTypeOption } from "@/entities/time-off/client";

/** `ownTypes` are the leave types the person's policy lists for itself; empty means the standard ones. */
export type MemberOption = { id: string; name: string; ownTypes: LeaveTypeOption[] };

// Whose leave an admin is recording, and its type. The two go together because
// the types on offer follow the person: a type only one policy lists is offered
// only for the people on that policy (O1.166).
export function LogWhoAndType({ members, memberId, leaveType, onChange }: {
  members: MemberOption[];
  memberId: string;
  leaveType: string;
  onChange: (next: { memberId: string; leaveType: string }) => void;
}) {
  const typesFor = (id: string) => recordableLeaveTypes(members.find((m) => m.id === id)?.ownTypes);

  // A type only the last person's policy lists must not stay picked for the next.
  function pickMember(id: string) {
    onChange({ memberId: id, leaveType: typesFor(id).some((t) => t === leaveType) ? leaveType : "vacation" });
  }

  return (
    <>
      <div className="admin-field">
        <label className="admin-label" htmlFor="to-member">Team member</label>
        <PersonSelect
          id="to-member"
          value={memberId}
          onChange={pickMember}
          emptyLabel="Select…"
          options={members.map((m) => ({ value: m.id, label: m.name }))}
        />
      </div>

      <div className="admin-field">
        <label className="admin-label" htmlFor="to-type">Leave type</label>
        <select
          id="to-type"
          className="admin-select"
          value={leaveType}
          onChange={(e) => onChange({ memberId, leaveType: e.target.value })}
        >
          {typesFor(memberId).map((t) => (
            <option key={t} value={t}>{LEAVE_TYPE_LABEL[t]}</option>
          ))}
        </select>
      </div>
    </>
  );
}
