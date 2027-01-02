import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isForkTree } from "@/scripts/fork-tree.mjs";
import { FLAGGED_TABLES, PRACTICE_FUNCTIONS } from "./practice-shared";

// Nothing leaves the practice company (docs/engineering/practice-company.md, "What a practice
// request may not do"), proven at the doors rather than by running every action. In the practice
// world every request to the database goes through one client, whose fetch refuses what leaves it
// (practice-shared.test.ts runs that door), and every other connection a server file opens is
// listed here with what it does in the practice world. A file that opens a new connection fails
// this test until it is listed.

const ROOTS = ["app", "entities", "kernel"];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && !e.name.startsWith(".") && e.name !== "__tests__") sourceFiles(path, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name)) out.push(path);
  }
  return out;
}
const files = ROOTS.flatMap((r) => sourceFiles(r)).concat(["proxy.ts"]);
const sources = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
const read = (f: string) => sources.get(f) ?? "";
/** The source without its comments, so a file that only mentions a call is not taken for one that makes it. */
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
const isClient = (f: string) => /^\s*(\/\/[^\n]*\n|\s)*["']use client["']/.test(read(f));

const REFUSES = /refuseOutsideRealWorld\(|worldForRequest\(\)\)\s*!==\s*"real"/;
const HOLDS = /heldBack\(/;

describe("the database", () => {
  it("is reached with the service key through kernel/data/supabase.ts alone", () => {
    const makers = files.filter((f) => /\bcreate(Server|Browser)?Client\s*[<(]/.test(code(f)));
    expect(makers.sort()).toEqual(
      [
        // The one service-key client every server read and write goes through.
        "kernel/data/supabase.ts",
        // Sign-in only, with the publishable key and the person's own session: auth, never a table.
        "app/api/auth/callback/route.ts",
        "kernel/data/supabase/browser.ts",
        "kernel/data/supabase/server.ts",
        "proxy.ts",
      ].sort(),
    );
    for (const f of makers.filter((f) => f !== "kernel/data/supabase.ts")) expect(read(f), f).not.toMatch(/SUPABASE_SECRET_KEY/);
    expect(read("kernel/data/supabase.ts")).toMatch(/global: \{ fetch: worldAwareFetch \}/);
  });

  it("is reached directly by the two assistants alone, and both refuse outside the real world", () => {
    const direct = files.filter((f) => /from ["']postgres["']/.test(code(f)));
    expect(direct.sort()).toEqual(["entities/assistant/lib/admin-chat/db.ts", "entities/assistant/lib/read-executor.ts"]);
    for (const f of direct) expect(read(f), f).toMatch(REFUSES);
  });

  it("lets the practice world call only functions that read, and Reset", () => {
    expect([...PRACTICE_FUNCTIONS].sort()).toEqual(
      ["practice_reset", "search_candidates", "search_cards", "search_companies", "search_deals", "search_invoices", "search_people", "world_is_practice"].sort(),
    );
  });

  it("knows at least one table with a practice side, so none of this passes by reading nothing", () => {
    expect(FLAGGED_TABLES.size).toBeGreaterThan(0);
  });
});

/** Every server file that opens its own network connection, and what it does in the practice world. */
const CONNECTIONS: Record<string, "refuses" | "held" | "door" | "machine" | "reads"> = {
  // Refused outside the real world before any call, or answered as not configured (Lark).
  "entities/finance/lib/qbo.ts": "refuses",
  "entities/coaching/lib/zoom.ts": "refuses",
  "entities/coaching/lib/learning-platform.ts": "refuses",
  "entities/campaigns/lib/facebook-post.ts": "refuses",
  "entities/htt/registrations.ts": "refuses",
  "entities/property/adapters/propertyme/index.ts": "refuses",
  "kernel/messaging/lark-transport.ts": "refuses",
  "kernel/messaging/lark-user.ts": "refuses",
  // Held back by heldBack() before anything is sent (practice-senders.test.ts).
  "kernel/messaging/lark.ts": "held",
  "kernel/messaging/telegram.ts": "held",
  // The data client itself: the door practice-shared.test.ts runs.
  "kernel/data/world-fetch.ts": "door",
  // Called by a contributor's machine with its own key: no person is signed in, so there is no practice session.
  "entities/htt/api/ingest/session/route.ts": "machine",
  // Reads only: a file's signed URL from storage, public pages and feeds, exchange rates, analytics,
  // GitHub, Notion, the learning platform, the property system.
  "entities/boards/lib/deliverable-files.ts": "reads",
  "entities/campaigns/lib/ai/brand-writer.ts": "reads",
  "entities/campaigns/lib/blog-publish.ts": "reads",
  "entities/campaigns/lib/brand-logos.ts": "reads",
  "entities/campaigns/lib/learner-progress.ts": "reads",
  "entities/campaigns/lib/letter/sources.ts": "reads",
  "entities/campaigns/lib/letter/step-assemble.ts": "reads",
  "entities/campaigns/lib/publish-editor/tools.ts": "reads",
  "entities/company-os/lib/vercel-analytics.ts": "reads",
  "entities/htt/github.ts": "reads",
  "entities/property/adapters/propertyme/client.ts": "reads",
  "entities/reimbursements/lib/document-store.ts": "reads",
  "entities/training/lib/certifications-sync.ts": "reads",
  "kernel/data/fx.ts": "reads",
  "kernel/mcp/sign-in.ts": "reads",
  // The browser's own call to this app's search route.
  "kernel/ui/search-client.ts": "reads",
};

describe("every other connection a server file opens", () => {
  const opening = files.filter((f) => !isClient(f) && /\bfetch\(/.test(code(f)));
  // The public fork is not sent some of these files and gets stubs that open nothing for others, so
  // there the list holds for the ones that do open a connection. Here every entry has to hold.
  const listed = Object.entries(CONNECTIONS).filter(([f]) => !isForkTree(process.cwd()) || opening.includes(f));

  it("is listed with what it does in the practice world", () => {
    const unlisted = opening.filter((f) => !(f in CONNECTIONS));
    expect(unlisted, "a new connection: list it in CONNECTIONS, refusing outside the real world if it writes").toEqual([]);
  });

  it("refuses or holds back where it reaches a system that could be changed", () => {
    for (const [f, what] of listed) {
      if (what === "refuses") expect(read(f), f).toMatch(REFUSES);
      if (what === "held") expect(read(f), f).toMatch(HOLDS);
    }
  });

  it("changes nothing in the files listed as reading", () => {
    for (const [f, what] of listed) {
      // Notion's query and this app's own search are reads sent as a POST.
      if (what !== "reads" || f === "entities/campaigns/lib/letter/sources.ts" || f === "kernel/ui/search-client.ts") continue;
      expect(code(f), f).not.toMatch(/method:\s*["'](POST|PUT|PATCH|DELETE)["']/);
    }
  });

  it("names only files that still open one, so the list can't go stale", () => {
    for (const [f] of listed) expect(opening, f).toContain(f);
  });
});

describe("the systems reached through their own library", () => {
  it("starts no Stripe checkout outside the real world", () => {
    const starting = files.filter((f) => /stripe\.(checkout|customers|refunds|paymentIntents|subscriptions|invoices|products|prices|paymentLinks|billingPortal)\b[\w.]*\.(create|update|del|cancel|expire)\(/.test(code(f)));
    expect(starting.length).toBeGreaterThan(0);
    for (const f of starting) expect(read(f), f).toMatch(REFUSES);
  });

  it("sends no email outside the real world, whichever file holds the Resend client", () => {
    const sending = files.filter((f) => /resend\.(emails|batch|broadcasts)\.\w+\(/.test(code(f)) || /new Resend\(/.test(code(f)));
    expect(sending.length).toBeGreaterThan(0);
    for (const f of sending) expect(read(f), f).toMatch(HOLDS);
  });
});
