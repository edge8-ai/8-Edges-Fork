"use client";

import { offeredLeaveTypes, type LeaveTypeOption } from "@/entities/time-off/client";

// The leave type picker of the request sheet. A policy that lists its own types
// (O1.166) gets them in two groups, by what each does to the balance, with the
// note that says when to pick it. Every other policy keeps the row of chips it
// has always had, so a list saved for one team changes nobody else's form.
export function TypePicker({ bankTypes, ownTypes, value, onPick }: {
  bankTypes: readonly string[];
  ownTypes: readonly LeaveTypeOption[];
  value: string;
  onPick: (type: string) => void;
}) {
  const offered = offeredLeaveTypes(ownTypes);

  if (ownTypes.length === 0) {
    return (
      <div className="to-types" role="radiogroup" aria-labelledby="to-type-l">
        {offered.map((o) => (
          <button
            key={o.type}
            type="button"
            role="radio"
            aria-checked={value === o.type}
            className={`to-type c-${o.type}${value === o.type ? " is-on" : ""}`}
            onClick={() => onPick(o.type)}
          >
            <span className="to-tdot" aria-hidden="true" />
            {o.label}
          </button>
        ))}
      </div>
    );
  }

  const groups = [
    { key: "bank", title: "Taken from your balance", types: offered.filter((o) => bankTypes.includes(o.type)) },
    { key: "apart", title: "Not taken from your balance", types: offered.filter((o) => !bankTypes.includes(o.type)) },
  ].filter((g) => g.types.length > 0);
  // One set of native radios across both groups, so the arrow keys move through
  // every type and a screen reader hears one choice.
  return (
    <div role="radiogroup" aria-labelledby="to-type-l">
      {groups.map((g) => (
        <div key={g.key} className="to-tgroup" role="group" aria-labelledby={`to-tg-${g.key}`}>
          <p className="to-tgh" id={`to-tg-${g.key}`}>{g.title}</p>
          <div className="to-tlist">
            {g.types.map((o) => (
              <label key={o.type} className={`to-trow c-${o.type}${value === o.type ? " is-on" : ""}`}>
                <span className="to-tdot" aria-hidden="true" />
                <span className="u-min-0">
                  <b>{o.label}</b>
                  {o.note && <small>{o.note}</small>}
                </span>
                <input className="to-tr" type="radio" name="to-leave-type" value={o.type} checked={value === o.type} onChange={() => onPick(o.type)} />
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
