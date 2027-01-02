import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LeaveTypeOption } from "@/entities/time-off/client";
import { TypePicker } from "./TypePicker";

const render = (ownTypes: LeaveTypeOption[], bankTypes = ["vacation", "sick"]) =>
  renderToStaticMarkup(<TypePicker bankTypes={bankTypes} ownTypes={ownTypes} value="vacation" onPick={() => {}} />);

describe("TypePicker", () => {
  // A list saved for one team must change nobody else's form (O1.166).
  it("keeps the eight chips, by their usual names, for a policy that lists none of its own", () => {
    const html = render([], ["vacation", "sick", "personal", "other"]);
    const names = [...html.matchAll(/<\/span>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(names).toEqual(["Vacation", "Sick", "Personal", "Parental", "Bereavement", "Unpaid", "Public holiday", "Other"]);
    expect(html.match(/class="to-type c-/g)).toHaveLength(8);
    expect(html).not.toMatch(/to-trow|your balance|type="radio"/);
  });

  it("groups a policy's own types by what they do to the balance", () => {
    const html = render([
      { type: "vacation", label: "Annual leave", note: "Anything personal" },
      { type: "wedding", label: "Wedding leave", note: "3 paid days", days: 3 },
    ]);
    expect(html).toMatch(/Taken from your balance[\s\S]*Annual leave[\s\S]*Not taken from your balance[\s\S]*Wedding leave/);
    expect(html).not.toContain("to-type c-");
  });
});
