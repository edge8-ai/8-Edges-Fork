// The App answers on two hosts (next.config.mjs, hybridHosts): App pages on the
// public domain move to the App's host, pages the App does not own move off
// it, and /api/* never moves. This resolves real requests through Next's own
// route matcher and its has/missing check, in Next's order (redirects, then
// beforeFiles rewrites), because the traps are in the matching: a trailing
// slash a param drops, a prefix that swallows a longer folder name, a file
// that looks like a page.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { hybridHosts } from "../next.config.mjs";

const require = createRequire(import.meta.url);
const { getPathMatch } = require("next/dist/shared/lib/router/utils/path-match");
const { modifyRouteRegex } = require("next/dist/lib/redirect-status");
const { prepareDestination, matchHas } = require("next/dist/shared/lib/router/utils/prepare-destination");
const { formatUrl } = require("next/dist/shared/lib/router/utils/format-url");

const APP = "https://app.example.com";
const SITE = "https://www.example.com";
const hosts = hybridHosts({
  appOrigin: APP,
  siteOrigin: `${SITE}/`,
  appSegments: ["team", "admin", "portal", "t", "front-door", "workflows", "proposals", "unsubscribe", "new-member-onboarding"],
  // A folder the App shares with the public site. The sub-path is invented: the
  // mechanism is what is under test, and next.config.mjs names the real one
  // (gen-app-mounts.test.mjs proves the App mounts nothing else there).
  siteSections: { workflows: ["members"] },
});

// What Next does with one request: the first matching redirect, else the
// first matching beforeFiles rewrite, else the request goes on unchanged.
function resolve(host, url) {
  const { pathname, searchParams } = new URL(url, "http://x");
  const query = Object.fromEntries(searchParams);
  const req = { headers: { host } };
  const first = (routes) => {
    for (const route of routes) {
      const match = getPathMatch(route.source, { strict: true, removeUnnamedParams: true, regexModifier: (r) => modifyRouteRegex(r) });
      const params = match(pathname);
      if (!params) continue;
      const hasParams = matchHas(req, query, route.has, route.missing);
      if (!hasParams) continue;
      const { parsedDestination } = prepareDestination({ appendParamsToQuery: false, destination: route.destination, params: { ...params, ...hasParams }, query });
      return formatUrl(parsedDestination);
    }
    return null;
  };
  const to = first(hosts.redirects);
  if (to) return `redirect ${to}`;
  const rewrite = first(hosts.beforeFiles);
  return rewrite ? `serve ${rewrite}` : "serve";
}

describe("the App's two hosts", () => {
  it.each([
    // An App page on the public domain moves to the App's host, path and query kept.
    ["www.example.com", "/team/", `redirect ${APP}/team/`],
    ["www.example.com", "/team/workboard/?card=12", `redirect ${APP}/team/workboard/?card=12`],
    ["example.com", "/portal/login/", `redirect ${APP}/portal/login/`],
    ["www.example.com", "/t/abc123/", `redirect ${APP}/t/abc123/`],
    ["www.example.com", "/unsubscribe/?token=x", `redirect ${APP}/unsubscribe/?token=x`],
    ["www.example.com", "/front-door/", `redirect ${APP}/front-door/`],
    ["www.example.com", "/new-member-onboarding/", `redirect ${APP}/new-member-onboarding/`],
    // /t is a whole segment: the public site's /the-stack is not an App page.
    ["www.example.com", "/the-stack/", "serve"],
    // Files under an App folder move with it.
    ["www.example.com", "/proposals/acme-2026.html", `redirect ${APP}/proposals/acme-2026.html`],
    // The public workflow and help pages are the marketing site's since 1 Dec
    // 2026: on the public domain they fall through to it, files included.
    ["www.example.com", "/workflows/", "serve"],
    ["www.example.com", "/workflows/recruitment/", "serve"],
    ["www.example.com", "/workflows/proposal-to-contract.html", "serve"],
    ["www.example.com", "/help/workboard/", "serve"],
    // The App's sub-path of a shared folder stays an App page, files included.
    ["www.example.com", "/workflows/members/", `redirect ${APP}/workflows/members/`],
    ["www.example.com", "/workflows/members/acme/plan/?x=1", `redirect ${APP}/workflows/members/acme/plan/?x=1`],
    ["www.example.com", "/workflows/members/acme/deck.html", `redirect ${APP}/workflows/members/acme/deck.html`],
    // The sub-path is a whole segment: a public page whose slug starts with it is the site's.
    ["www.example.com", "/workflows/members-retreat/", "serve"],
    // The public domain's robots and sitemap are the marketing site's.
    ["www.example.com", "/robots.txt", "serve"],
    ["www.example.com", "/sitemap.xml", "serve"],
    // Webhooks and the forms' forwarders never move.
    ["www.example.com", "/api/webhooks/stripe/", "serve"],
    ["www.example.com", "/api/stats", "serve"],
    // The public site's own pages fall through to the fallback.
    ["www.example.com", "/", "serve"],
    ["www.example.com", "/post/some-slug/", "serve"],
    // The bare apex folds into the www site, path and query kept, files included.
    ["example.com", "/", `redirect ${SITE}/`],
    ["example.com", "/about/", `redirect ${SITE}/about/`],
    ["example.com", "/about", `redirect ${SITE}/about`],
    ["example.com", "/post/some-slug/?utm_source=x", `redirect ${SITE}/post/some-slug/?utm_source=x`],
    ["example.com", "/robots.txt", `redirect ${SITE}/robots.txt`],
    // /api is a whole segment: a page that only starts with it still moves.
    ["example.com", "/apiary/", `redirect ${SITE}/apiary/`],
    // Machine addresses on the apex never move: webhooks do not follow redirects.
    ["example.com", "/api/stats/", "serve"],
    ["example.com", "/api/webhooks/stripe", "serve"],
    ["example.com", "/api", "serve"],
    ["example.com", "/.well-known/oauth-protected-resource", "serve"],
    // An App page on the apex goes straight to the App's host, one hop.
    ["example.com", "/team/workboard/", `redirect ${APP}/team/workboard/`],
    // On the App's host: the Front door at its root, App pages served as they are.
    ["app.example.com", "/", "serve /front-door"],
    ["app.example.com", "/team/workboard/", "serve"],
    ["app.example.com", "/api/telemetry/sessions/", "serve"],
    ["app.example.com", "/_next/static/chunks/main.js", "serve"],
    // A file stays where it is, so the Front door's photos load.
    ["app.example.com", "/homepage/images/3.jpg", "serve"],
    // The App's host keeps its own robots and sitemap.
    ["app.example.com", "/robots.txt", "serve /api/app-host/robots"],
    ["app.example.com", "/sitemap.xml", "serve /api/app-host/sitemap"],
    // A marketing page moves to the public domain.
    ["app.example.com", "/about/", `redirect ${SITE}/about/`],
    ["app.example.com", "/post/some-slug/?utm_source=x", `redirect ${SITE}/post/some-slug/?utm_source=x`],
    ["app.example.com", "/the-stack/", `redirect ${SITE}/the-stack/`],
    // The public workflow and help pages moved to the public domain, the
    // standalone workflow pages (files) with them.
    ["app.example.com", "/workflows/", `redirect ${SITE}/workflows/`],
    ["app.example.com", "/workflows/recruitment/?utm_source=x", `redirect ${SITE}/workflows/recruitment/?utm_source=x`],
    ["app.example.com", "/workflows/proposal-to-contract.html", `redirect ${SITE}/workflows/proposal-to-contract.html`],
    ["app.example.com", "/workflows/members-retreat/", `redirect ${SITE}/workflows/members-retreat/`],
    ["app.example.com", "/help/", `redirect ${SITE}/help/`],
    ["app.example.com", "/help/workboard/", `redirect ${SITE}/help/workboard/`],
    // The App's sub-path stays where its sign-in cookies are, pages and files.
    ["app.example.com", "/workflows/members/", "serve"],
    ["app.example.com", "/workflows/members/acme/plan/", "serve"],
    ["app.example.com", "/workflows/members/acme/deck.html", "serve"],
  ])("%s%s → %s", (host, url, expected) => {
    expect(resolve(host, url)).toBe(expected);
  });

  it("keeps the marketing fallback, a proxy that forwards cookies, off the App's host", () => {
    const fallback = { source: "/:path*", destination: "https://marketing.example.com/:path*", ...hosts.elsewhere };
    const proxied = (host) => Boolean(matchHas({ headers: { host } }, {}, fallback.has, fallback.missing));
    expect(proxied("www.example.com")).toBe(true);
    expect(proxied("example.com")).toBe(true);
    expect(proxied("app.example.com")).toBe(false);
  });

  it("adds no apex rule when the public site has no www, so a fork on its bare domain is not redirected", () => {
    const bare = hybridHosts({ appOrigin: APP, siteOrigin: "https://example.com", appSegments: ["team"] });
    const hosts = bare.redirects.flatMap((r) => r.has ?? []).map((h) => h.value);
    expect(hosts.every((v) => v === "app\\.example\\.com")).toBe(true);
  });

  it("does nothing without the App's origin, so a fork, a preview or a dev server has one host", () => {
    expect(hybridHosts({ appOrigin: undefined, siteOrigin: SITE, appSegments: ["team"] })).toEqual({ redirects: [], beforeFiles: [], elsewhere: {} });
    expect(hybridHosts({ appOrigin: APP, siteOrigin: "", appSegments: ["team"] })).toEqual({ redirects: [], beforeFiles: [], elsewhere: {} });
  });
});
