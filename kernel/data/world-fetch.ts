import { FLAGGED_TABLES, PRACTICE_FUNCTIONS, PracticeRefusal, WORLD_HEADER, worldForRequest } from "@/kernel/identity/practice-shared";

// The practice company at the database's door (docs/engineering/practice-company.md, "How a
// request finds its world"). Every request belongs to a world, real or practice, decided once per
// request by the resolver kernel/identity/practice.ts registers. This door applies it, so no file
// that reaches a table with a practice side has to remember:
//
//   - those tables, and any of them embedded in a select, are limited to the request's world
//     (`is_practice=eq.false` in the real one) on every read, update and delete. An insert takes
//     the world from the column's default, and the database refuses a cross-world write whatever
//     this does;
//   - a practice request carries the world as a header, which the database reads
//     (company_os.world_is_practice());
//   - a practice request may not leave the practice world: no write to a table without a practice
//     side, no other schema, no file or login change, and no database function off the list;
//   - a request whose world was refused (a lapsed practice session, practice beside a view as
//     someone else) is refused outright.
const READ_ONLY_STORAGE_POST = /^\/storage\/v1\/object\/(list|sign|info)\//;
const PROFILE_HEADERS = { read: "Accept-Profile", write: "Content-Profile" } as const;
const WORLD_SCHEMA = "company_os";

/**
 * The relations a PostgREST select embeds, each as the path of names its rows
 * come back under (an alias where one is given) and the table it names.
 */
export function embeddedRelations(select: string): { path: string[]; table: string }[] {
  const out: { path: string[]; table: string }[] = [];
  const walk = (text: string, prefix: string[]) => {
    let depth = 0;
    let start = 0;
    const items: string[] = [];
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if ((c === "," && depth === 0) || i === text.length) {
        items.push(text.slice(start, i));
        start = i + 1;
      }
    }
    for (const raw of items) {
      const item = raw.trim();
      const open = item.indexOf("(");
      if (open < 0 || !item.endsWith(")")) continue;
      const head = item.slice(0, open).replace(/^\.\.\./, "");
      const [alias, rest] = head.includes(":") ? head.split(":", 2) : [null, head];
      const table = rest.split("!")[0].trim().replace(/^"|"$/g, "");
      const path = [...prefix, (alias ?? table).trim()];
      out.push({ path, table });
      walk(item.slice(open + 1, -1), path);
    }
  };
  walk(select, []);
  return out;
}

/**
 * The request a world sends: the URL with the flagged tables limited to the
 * world, and for practice the world header. Throws a PracticeRefusal for what a
 * practice request may not do. Exported for its test.
 */
export function worldRequest(url: URL, method: string, headers: Headers, world: "real" | "practice"): { url: URL; headers: Headers; changed: boolean } {
  const writes = method !== "GET" && method !== "HEAD";
  const practice = world === "practice";
  let changed = false;
  if (practice) {
    if (url.pathname.startsWith("/storage/v1/") && writes && !READ_ONLY_STORAGE_POST.test(url.pathname)) throw new PracticeRefusal("file");
    if (url.pathname.startsWith("/auth/v1/") && writes) throw new PracticeRefusal("login");
    headers.set(WORLD_HEADER, "practice");
    changed = true;
  }
  const rest = /^\/rest\/v1\/(.+)$/.exec(url.pathname);
  if (!rest) return { url, headers, changed };
  const schema = headers.get(writes ? PROFILE_HEADERS.write : PROFILE_HEADERS.read) ?? "public";
  const name = decodeURIComponent(rest[1]);
  if (practice) {
    if (schema !== WORLD_SCHEMA) throw new PracticeRefusal("schema", schema);
    if (name.startsWith("rpc/")) {
      const fn = name.slice(4);
      if (!PRACTICE_FUNCTIONS.has(fn)) throw new PracticeRefusal("function", fn);
      return { url, headers, changed };
    }
    if (writes && !FLAGGED_TABLES.has(name)) throw new PracticeRefusal("shared-table", name);
  }
  if (schema !== WORLD_SCHEMA || name.startsWith("rpc/") || method === "POST" || method === "PUT") return { url, headers, changed };
  const value = `eq.${practice}`;
  if (FLAGGED_TABLES.has(name)) {
    url.searchParams.append("is_practice", value);
    changed = true;
  }
  const select = url.searchParams.get("select");
  if (select) {
    for (const rel of embeddedRelations(select)) {
      if (!FLAGGED_TABLES.has(rel.table)) continue;
      url.searchParams.append(`${rel.path.join(".")}.is_practice`, value);
      changed = true;
    }
  }
  return { url, headers, changed };
}

/**
 * A refusal as the response PostgREST would give, never sent anywhere. Thrown
 * instead, it would be caught by postgrest-js, which retries a read three
 * times with a growing wait before handing back the same error; a 403 comes
 * back at once, as `{ error }`, with the refusal's digest as its code.
 */
function refusalResponse(refusal: PracticeRefusal): Response {
  return new Response(JSON.stringify({ code: refusal.digest, message: refusal.message, details: null, hint: null }), {
    status: 403,
    headers: { "content-type": "application/json" },
  });
}

/** The fetch every request of the database client goes through. */
export async function worldAwareFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const world = await worldForRequest();
  if (world === "refused") return refusalResponse(new PracticeRefusal("lapsed"));
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  let sent: ReturnType<typeof worldRequest>;
  try {
    sent = worldRequest(new URL(href), method, headers, world);
  } catch (err) {
    if (err instanceof PracticeRefusal) return refusalResponse(err);
    throw err;
  }
  if (!sent.changed) return fetch(input, init);
  return fetch(sent.url.href, { ...init, method, headers: sent.headers });
}
