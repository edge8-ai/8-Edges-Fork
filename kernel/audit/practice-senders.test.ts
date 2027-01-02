import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// In the practice company every kernel sender holds back, as it does in a shadow run
// (shadow-senders.test.ts, whose setup this copies): nothing reaches Lark, Resend, Telegram or an
// event subscriber. The same calls in the real one do reach them, which proves the test would catch
// a sender that forgot to ask.

process.env.RESEND_API_KEY = "re_test";
process.env.EMAIL_FROM = "Edge8 <hello@example.test>";
for (const v of ["LARK_OPS_WEBHOOK_URL", "LARK_MARKETING_WEBHOOK_URL", "LARK_COACHING_WEBHOOK_URL", "LARK_PRODUCT_WEBHOOK_URL", "LARK_EO_WEBHOOK_URL"]) {
  process.env[v] = `https://lark.example.test/${v}`;
}
process.env.TELEGRAM_BOT_TOKEN = "t";
process.env.TELEGRAM_CHAT_ID = "c";

const resendSend = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => ({ data: { id: "m1" }, error: null })));
vi.mock("resend", () => ({ Resend: class { emails = { send: resendSend }; } }));
// Every Lark API call succeeds; the address lookup finds one open_id.
const larkFetch = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ code: 0, data: { user_list: [{ user_id: "ou_1" }] } }))));
vi.mock("@/kernel/messaging/lark-transport", () => ({
  larkConfigured: () => true,
  larkFetch: (...a: unknown[]) => larkFetch(...a),
  readJson: async (res: Response) => res.json(),
}));
vi.mock("@/kernel/messaging/dm-preference", () => ({ larkDmOptedOut: async () => false }));
vi.mock("@/kernel/messaging/lark-log", () => ({ logLarkMessage: vi.fn(async () => undefined) }));
vi.mock("@/kernel/audit/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/kernel/events/deliveries", () => ({ recordDelivery: vi.fn(async () => undefined) }));
vi.mock("@/kernel/identity/person-by-email", () => ({ personIdForEmail: async () => null }));
vi.mock("@/kernel/identity/company-by-email-domain", () => ({ companyIdForEmailDomain: async () => null }));
vi.mock("@/kernel/data/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update", "eq", "in", "limit", "maybeSingle", "single"]) chain[op] = () => chain;
  chain.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve);
  return { companyOs: { from: () => chain, rpc: async () => ({ data: null, error: null }) } };
});
const webFetch = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify({ code: 0 })));
vi.stubGlobal("fetch", webFetch);

const { runStore, outsideShadow } = await import("./run-context");
type Ctx = import("./run-context").RunContext;
const { registerWorldResolver } = await import("@/kernel/identity/practice-shared");
const { sendTransactionalEmail } = await import("@/kernel/messaging/email");
const lark = await import("@/kernel/messaging/lark");
const { sendLarkDm, sendLarkCard } = await import("@/kernel/messaging/lark-api");
const { sendTelegramMessage } = await import("@/kernel/messaging/telegram");
const { publish, subscribe, resetSubscribers } = await import("@/kernel/events/bus");

// Every sender, once, with what it answered.
async function sendEverything(): Promise<unknown[]> {
  const handler = vi.fn(async () => undefined);
  resetSubscribers();
  subscribe("boards", "board.card.completed", handler);
  const out: unknown[] = [
    await sendTransactionalEmail({ to: ["a@example.test", "b@example.test"], subject: "Your follow-up", html: "<p>hi</p>" }),
    await lark.notifyOps("ops notice", { keep: true }),
    await lark.notifyMarketing({ card: { header: {} } }, { keep: true }),
    await lark.sendLarkMessage("coaching notice"),
    await lark.notifyProduct("product notice", { keep: true }),
    await lark.notifyEo("eo notice", { keep: true }),
    await sendLarkDm("ana@example.test", "a DM", { category: "workboard" }),
    await sendLarkCard("ana@example.test", { header: {} }),
    await sendTelegramMessage("telegram notice"),
    await publish("board.card.completed", { taskId: "t1", boardSlug: "b", subjectType: null, subjectId: null }),
  ];
  out.push(handler.mock.calls.length);
  return out;
}

beforeEach(() => {
  resendSend.mockClear();
  larkFetch.mockClear();
  webFetch.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => registerWorldResolver(undefined));

describe("the kernel's senders in the practice world (docs/engineering/practice-company.md)", () => {
  it("send nothing and answer not delivered, every one of them", async () => {
    registerWorldResolver(async () => "practice");
    const out = await sendEverything();
    expect(resendSend).not.toHaveBeenCalled();
    expect(larkFetch).not.toHaveBeenCalled();
    expect(webFetch).not.toHaveBeenCalled();
    expect(out).toEqual([false, false, false, false, false, false, false, false, undefined, undefined, 0]);
  });

  it("send nothing from a refused world either: a lapsed practice session", async () => {
    registerWorldResolver(async () => "refused");
    await sendEverything();
    expect(resendSend).not.toHaveBeenCalled();
    expect(webFetch).not.toHaveBeenCalled();
  });

  it("can't be let out by outsideShadow: the practice world is asked after the run's mode", async () => {
    registerWorldResolver(async () => "practice");
    const ctx: Ctx = { routineId: "/api/cron/chain/", runId: "run-1", mode: "shadow", aiCalls: 0, aiInput: 0, aiOutput: 0, aiCacheRead: 0, aiCacheWrite: 0, withheld: [] };
    await runStore().run(ctx, () => outsideShadow("the alert about the run's own repeated failure", () => lark.notifyOps("routine failing")));
    expect(webFetch).not.toHaveBeenCalled();
  });

  it("send as before in the real world, which proves each one asks", async () => {
    registerWorldResolver(async () => "real");
    const out = await sendEverything();
    expect(resendSend).toHaveBeenCalledOnce();
    expect(webFetch).toHaveBeenCalledTimes(6);
    expect(out.at(-1)).toBe(1);
  });
});
