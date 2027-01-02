import { beforeEach, describe, expect, it, vi } from "vitest";

// The two asks behind the invoice mirror: the whole list, and "do you still have
// these". What matters in both is that a failure is never an empty answer.
const qboFetch = vi.hoisted(() => vi.fn());
vi.mock("./qbo", () => ({ qboFetch }));

import { listQboInvoices, qboInvoicesStillThere } from "./qbo-invoices";

const answer = (...ids: string[]) => ({ ok: true, json: { QueryResponse: { Invoice: ids.map((Id) => ({ Id, TotalAmt: 10 })) } } });
const page = (n: number) => answer(...Array.from({ length: n }, (_, i) => String(i)));
const asked = () => qboFetch.mock.calls.map(([path]) => decodeURIComponent(String(path).replace("/query?query=", "")));

beforeEach(() => { qboFetch.mockReset(); });

describe("listQboInvoices", () => {
  it("reads page after page until a short one", async () => {
    qboFetch.mockResolvedValueOnce(page(1000)).mockResolvedValueOnce(page(2));
    const listed = await listQboInvoices("aio", "2024-01-01");
    expect(listed.ok && listed.invoices).toHaveLength(1002);
    expect(asked()).toEqual([
      "select * from Invoice where TxnDate >= '2024-01-01' order by TxnDate startposition 1 maxresults 1000",
      "select * from Invoice where TxnDate >= '2024-01-01' order by TxnDate startposition 1001 maxresults 1000",
    ]);
    expect(qboFetch.mock.calls.every(([, , entity]) => entity === "aio")).toBe(true);
  });

  it("is an error when a later page fails, not the pages before it", async () => {
    qboFetch.mockResolvedValueOnce(page(1000)).mockResolvedValueOnce({ ok: false, error: "QBO 500" });
    expect(await listQboInvoices("edge8", "2024-01-01")).toEqual({ ok: false, error: "QBO 500" });
  });

  it("is an error when the list never ends, rather than the first fifty pages of it", async () => {
    qboFetch.mockResolvedValue(page(1000));
    expect(await listQboInvoices("edge8", "2024-01-01")).toMatchObject({ ok: false, error: expect.stringContaining("did not end after 50000") });
    expect(qboFetch).toHaveBeenCalledTimes(50);
  });
});

describe("qboInvoicesStillThere", () => {
  it("answers the ids QuickBooks returned, with a quote in an id escaped", async () => {
    qboFetch.mockResolvedValueOnce(answer("7"));
    expect(await qboInvoicesStillThere("edge8", ["7", "o'8"])).toEqual(["7"]);
    expect(asked()).toEqual(["select Id from Invoice where Id in ('7', 'o\\'8') maxresults 1000"]);
  });

  it("raises a failed ask, so no invoice is called deleted because of it", async () => {
    qboFetch.mockResolvedValueOnce({ ok: false, error: "QBO 429" });
    await expect(qboInvoicesStillThere("edge8", ["7"])).rejects.toThrow("QBO 429");
  });
});
