import { describe, expect, it, vi } from "vitest";

// The gateway is not under test here; datesFromReading is pure.
vi.mock("@/kernel/ai/gateway", () => ({ aiSite: () => ({ site: "contract-dates", model: "test", clientIfConfigured: () => null }) }));

const { datesFromReading, readContractDates, NOTHING_READ } = await import("./contract-dates");

describe("datesFromReading", () => {
  it("keeps real dates", () => {
    expect(datesFromReading({ starts_on: "2025-07-07", ends_on: "2027-07-06", open_ended: false })).toEqual({
      startsOn: "2025-07-07",
      endsOn: "2027-07-06",
      openEnded: false,
      read: true,
    });
  });

  it("drops a value that is not a calendar date rather than showing it", () => {
    expect(datesFromReading({ starts_on: "2025-02-30", ends_on: "07/07/2027", open_ended: false })).toEqual(NOTHING_READ);
  });

  it("drops an end before the start", () => {
    expect(datesFromReading({ starts_on: "2025-07-07", ends_on: "2024-07-06", open_ended: false }).endsOn).toBeNull();
  });

  it("gives an open-ended contract no end", () => {
    const d = datesFromReading({ starts_on: "2025-07-07", ends_on: "2027-07-06", open_ended: true });
    expect(d.endsOn).toBeNull();
    expect(d.openEnded).toBe(true);
  });

  it("counts no fixed term as read, even when no start date was found", () => {
    expect(datesFromReading({ starts_on: null, ends_on: null, open_ended: true })).toEqual({ startsOn: null, endsOn: null, openEnded: true, read: true });
  });
});

describe("readContractDates", () => {
  it("comes back as nothing read when the reader is not set up, so the admin types the dates", async () => {
    expect(await readContractDates(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toEqual(NOTHING_READ);
  });
});
