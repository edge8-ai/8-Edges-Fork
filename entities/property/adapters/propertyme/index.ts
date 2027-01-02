import type { PropertySource, TokenGrant } from "@/entities/property/lib/source";
import { refuseOutsideRealWorld } from "@/kernel/identity/practice-shared";
import { propertyMeReader } from "./client";
import { mapBalance, mapContact, mapInspection, mapJob, mapLot, mapMember, mapTask, mapTenancy } from "./mappers";

// PropertyMe, as Property reads it: what a run reads and how, and how it logs in. Read-only scopes on
// purpose: Property never writes to it.
//
// Its login server may rotate the refresh token on every refresh, which is why the token lives in one
// row and a rotation is written only over the token it spent (data/login.ts).
const AUTHORIZE_URL = "https://login.propertyme.com/connect/authorize";
const TOKEN_URL = "https://login.propertyme.com/connect/token";
const SCOPE = "contact:read property:read activity:read offline_access";
const VARIABLES = ["PROPERTYME_CLIENT_ID", "PROPERTYME_CLIENT_SECRET", "PROPERTYME_REDIRECT_URI"] as const;

function authorizeUrl(state: string, codeChallenge: string): string {
  const params = new URLSearchParams({
    client_id: process.env.PROPERTYME_CLIENT_ID ?? "",
    response_type: "code",
    scope: SCOPE,
    redirect_uri: process.env.PROPERTYME_REDIRECT_URI ?? "",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/** PropertyMe's token request: Basic client auth, every field in a form body, and the redirect URI with a code. */
async function postToken(grant: TokenGrant): Promise<{ status: number; body: string }> {
  await refuseOutsideRealWorld("PropertyMe");
  const form = new URLSearchParams(grant);
  if (grant.grant_type === "authorization_code") form.set("redirect_uri", process.env.PROPERTYME_REDIRECT_URI ?? "");
  const basic = Buffer.from(`${process.env.PROPERTYME_CLIENT_ID}:${process.env.PROPERTYME_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
  });
  return { status: res.status, body: await res.text() };
}

export const propertyMe: PropertySource = {
  id: "propertyme",
  name: "PropertyMe",
  specs: [
    { resource: "members", path: "/v1/members", mode: "full", table: "property_members", map: mapMember, compare: "content_hash" },
    { resource: "contacts", path: "/v1/contacts", mode: "delta", table: "property_contacts", map: mapContact, query: { IncludeArchived: true } },
    // Before the live list: it stops returning a unit once it is archived, so the sweep must already see it as archived, not gone.
    { resource: "units_archived", path: "/v1/lots/archived", mode: "paged", table: "property_units", map: mapLot, sinceParam: "ArchivedSince" },
    { resource: "units", path: "/v1/lots", mode: "delta", table: "property_units", map: mapLot },
    { resource: "tenancies", path: "/v1/tenancies", mode: "full", table: "property_tenancies", map: mapTenancy, query: { IncludeClosed: true }, compare: "content_hash" },
    { resource: "balances", path: "/v1/tenancies/balances", mode: "patch", table: "property_tenancies", map: mapBalance, compare: "balance_hash" },
    // Its Timestamp is always 0, so its cursor never narrows the read, and it is compared by hash instead.
    { resource: "inspections", path: "/v1/inspections", mode: "delta", table: "property_inspections", map: mapInspection, partialFeed: true, compare: "content_hash" },
    { resource: "jobs", path: "/v2/jobtasks", mode: "delta", table: "property_jobs", map: mapJob, partialFeed: true },
    { resource: "tasks", path: "/v1/tasks", mode: "delta", table: "property_tasks", map: mapTask, partialFeed: true },
    { resource: "inspections_history", path: "/v1/inspections/search", mode: "paged", table: "property_inspections", map: mapInspection, insertOnly: true },
    // It refuses more than ten days of DateCreated at a time, and a date in the future.
    {
      resource: "jobs_history", path: "/v2/jobtasks/search", mode: "windowed", table: "property_jobs", map: mapJob, insertOnly: true,
      window: { days: 10, from: "DateCreatedMin", to: "DateCreatedMax" },
    },
  ],
  dialect: {
    // It refuses a larger page.
    pageSize: 100,
    offset: "Offset",
    limit: "Limit",
    since: "Timestamp",
    idOf: (record) => (record as { Id?: unknown } | null)?.Id,
  },
  record: {
    property_inspections: (id) => `/v1/inspections/${encodeURIComponent(id)}`,
    property_jobs: (id) => `/v2/jobtasks/${encodeURIComponent(id)}`,
    property_tasks: (id) => `/v1/tasks/${encodeURIComponent(id)}`,
  },
  // Its list of vacancies also holds tenancies that are ending, and active tenancies have no list.
  counts: [
    { measure: "units", name: "Rental units", list: "/v1/lots/rentals" },
    { measure: "vacant", name: "Vacant units", list: null },
    { measure: "tenancies", name: "Active tenancies", list: null },
    { measure: "owners", name: "Owners", list: "/v1/contacts/ownerships" },
    { measure: "tenants", name: "Tenants", list: "/v1/contacts/tenants" },
  ],
  login: { variables: VARIABLES, scope: SCOPE, authorizeUrl, postToken },
  reader: propertyMeReader,
};
