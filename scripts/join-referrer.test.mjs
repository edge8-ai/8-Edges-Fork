// The join page's address carries a join link's token, and the finishing link
// adds the sealed claim from the email (I2.299.4). Neither may travel on in a
// Referer header to whatever the page loads or links to, so the join pages
// answer with Referrer-Policy: no-referrer. This resolves a real path through
// Next's own matcher, the way quests-redirect.test.mjs does for redirects.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config.mjs";

const require = createRequire(import.meta.url);
const { getPathMatch } = require("next/dist/shared/lib/router/utils/path-match");

async function headersFor(pathname) {
  const out = {};
  for (const route of (await nextConfig.headers?.()) ?? []) {
    if (route.has || route.missing) continue;
    const match = getPathMatch(route.source, { strict: true, removeUnnamedParams: true });
    if (!match(pathname)) continue;
    for (const h of route.headers) out[h.key] = h.value;
  }
  return out;
}

describe("Referrer-Policy on the join pages", () => {
  it("is no-referrer on a join link's page", async () => {
    expect(await headersFor("/team/join/q7Rw2kVx9mTzL4pBn8sYe3q7Rw2kVx9mTzL4pBn8sYe")).toMatchObject({ "Referrer-Policy": "no-referrer" });
  });

  it("is left to the default on the rest of the team surface", async () => {
    expect((await headersFor("/team/login"))["Referrer-Policy"]).toBeUndefined();
  });
});
