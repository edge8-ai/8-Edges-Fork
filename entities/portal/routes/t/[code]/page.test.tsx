import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The public ticket page (I2.332.3): whoever holds the code sees that ticket.
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
vi.mock("@/kernel/config/site-origin", () => ({ getSiteOrigin: async () => "https://app.test" }));
vi.mock("@/entities/retreats", () => ({
  formatEventDates: () => "1 December 2026",
  normalizeRegistrationStatus: (status: string) => status,
  normalizeTicketCode: (code: string) => (code === "bad" ? null : code.toUpperCase()),
  qrSvg: async (url: string) => `<svg data-url="${url}"></svg>`,
  ticketByCode: vi.fn(),
  ticketPath: (code: string) => `/t/${code}`,
}));

import { ticketByCode } from "@/entities/retreats";
import TicketPage from "./page";

const open = (code: string) => TicketPage({ params: Promise.resolve({ code }) });
const ticket = {
  attendee_name: "Sam Example", status: "registered", guest_count: 0, ticket_code: "ABCD2345",
  events: { title: "Winter Retreat", location: "Da Lat", starts_at: null, ends_at: null, timezone: "Asia/Ho_Chi_Minh" },
};

beforeEach(() => vi.mocked(ticketByCode).mockReset());

describe("the ticket page", () => {
  it("shows the ticket the code names", async () => {
    vi.mocked(ticketByCode).mockResolvedValue({ data: ticket, error: null } as never);
    const html = renderToStaticMarkup(await open("abcd2345"));
    expect(ticketByCode).toHaveBeenCalledWith("ABCD2345");
    for (const shown of ["Winter Retreat", "Sam Example", "https://app.test/t/ABCD2345"]) expect(html).toContain(shown);
  });

  it("is not found for a code no ticket has, and reads nothing for one that is not a code", async () => {
    await expect(open("bad")).rejects.toThrow("not found");
    expect(ticketByCode).not.toHaveBeenCalled();
    vi.mocked(ticketByCode).mockResolvedValue({ data: null, error: null } as never);
    await expect(open("abcd2345")).rejects.toThrow("not found");
  });

  it("raises when the ticket cannot be read, rather than saying it does not exist", async () => {
    vi.mocked(ticketByCode).mockResolvedValue({ data: null, error: { message: "connection reset" } } as never);
    await expect(open("abcd2345")).rejects.toThrow("read failed: [portal] ticket");
  });
});
