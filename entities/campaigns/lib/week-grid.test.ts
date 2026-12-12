import { describe, expect, it } from "vitest";
import type { ScheduleItem } from "./email-schedule-shared";
import { campaignCounts, campaignDays, dayAngle, expectedSlots, gapsOf, mondayOf, rowOf } from "./week-grid";

const post = (title: string, channel: string, day: string, status: ScheduleItem["status"] = "draft", campaignId = "c1"): ScheduleItem => ({
  key: `${channel}-${day}-${title}`, kind: "post", status, title, brandName: "Edge8", at: `${day}T00:00:00+07:00`, day, time: "", href: "#", channel, campaignId,
});
const week = { id: "c1", startsOn: "2026-12-14", endsOn: "2026-12-18" };

describe("rowOf", () => {
  it("splits LinkedIn into Dave's and the Edge8 page's by the title", () => {
    expect(rowOf(post("Day 1 of 5 · A · Dave LinkedIn", "linkedin", "2026-12-14"))).toBe("linkedin-dave");
    expect(rowOf(post("Day 1 of 5 · A · Edge8 LinkedIn", "linkedin", "2026-12-14"))).toBe("linkedin-edge8");
    expect(rowOf(post("Edge8 company LinkedIn: blog summary", "linkedin", "2026-12-14"))).toBe("linkedin-edge8");
  });
  it("puts an email in the email row and leaves out personal agents", () => {
    expect(rowOf({ ...post("The Edge 08", "x", "2026-12-16"), kind: "broadcast", channel: undefined })).toBe("email");
    expect(rowOf({ ...post("Agent", "x", "2026-12-16"), kind: "personal", channel: undefined })).toBeNull();
  });
});

describe("dayAngle", () => {
  it("reads the day and the angle from a day title", () => {
    expect(dayAngle("Day 2 of 5 · It's all inside the building · Dave X")).toEqual({ day: 2, of: 5, angle: "It's all inside the building" });
    expect(dayAngle("Three Ways to Run AI")).toBeNull();
  });
});

describe("the slots a campaign owes", () => {
  it("covers weekdays only, from start to end", () => {
    expect(campaignDays({ id: "c", startsOn: "2026-12-18", endsOn: "2026-12-21" })).toEqual(["2026-12-18", "2026-12-21"]);
    expect(mondayOf("2026-12-17")).toBe("2026-12-14");
  });
  it("owes five social posts a day, and a blog and a video on day one", () => {
    expect(expectedSlots(week)).toHaveLength(5 * 5 + 2);
  });
  it("counts a gap for each owed slot with no post", () => {
    const items = [post("Blog", "blog", "2026-12-14"), post("Day 1 of 5 · A · Dave LinkedIn", "linkedin", "2026-12-14", "approved")];
    const gaps = gapsOf(week, items);
    expect(gaps).toHaveLength(25);
    expect(gaps).not.toContainEqual({ row: "blog", day: "2026-12-14" });
    expect(gaps).toContainEqual({ row: "linkedin-edge8", day: "2026-12-14" });
    expect(campaignCounts(week, items)).toMatchObject({ expected: 27, drafted: 1, approved: 1, posted: 0 });
  });
});
