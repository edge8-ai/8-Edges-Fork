// The generated app/ follows the deployment, and so do the three hand-written
// surface shells: a shell is kept only when the entity that owns its surface
// is installed. Without this the minimal deployment carried the team hub's
// layout — which imports the team and coaching doors — with no page under it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { appPathOf, generateMounts, installedEntities, orphanLayouts, parseMount, renderMount, SURFACE_LAYOUT_OWNER, unmountedMatcher } from "./gen-app-mounts.mjs";
import { cronBodyOf, renderAutomations, renderVercelJson, scheduledCronModules } from "./gen-deployment.mjs";
import { isForkTree } from "./fork-tree.mjs";
import { loadManifest } from "./entity-manifest.mjs";
import { SITE_SECTIONS } from "../next.config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("surface shells follow their entity", () => {
  it("keeps all three shells for the full catalogue", () => {
    expect(orphanLayouts(installedEntities(root, "edge8"))).toEqual([]);
  });

  it("drops the team shell for a deployment without the team entity", () => {
    const installed = installedEntities(root, "minimal");
    expect(installed.has("team")).toBe(false);
    expect(orphanLayouts(installed)).toEqual(["app/team/(dashboard)/layout.tsx"]);
  });

  it("names an owner for every shell, and only shells", () => {
    expect(Object.keys(SURFACE_LAYOUT_OWNER).sort()).toEqual([
      "app/admin/(dashboard)/layout.tsx",
      "app/portal/(dashboard)/layout.tsx",
      "app/team/(dashboard)/layout.tsx",
    ]);
  });

  // No literal totals: a hard-coded count made every route-adding pull request
  // conflict with every other one. check:app-mounts proves the committed app/
  // matches the generator; this proves the minimal build is a strict subset of
  // the catalogue. The public fork has its own catalogue, so it skips this.
  it.skipIf(isForkTree(root))("mounts a strict subset of the catalogue for the minimal deployment", () => {
    const full = new Set(Object.keys(generateMounts(root, "edge8")));
    const minimal = Object.keys(generateMounts(root, "minimal"));
    expect(minimal.length).toBeGreaterThan(0);
    expect(minimal.filter((f) => !full.has(f))).toEqual([]);
    expect(full.size).toBeGreaterThan(minimal.length);
  });

  // The subset check above passes if the generator drops routes from both
  // builds, and check:app-mounts compares app/ only with the generator's own
  // output. So walk the entity trees here, apart from the generator, and map
  // each page and route handler by the documented rule (routes/<rest> is
  // app/<rest>, api/<rest> is app/api/<rest>): the full build must mount every
  // one. It names no total, so adding a route conflicts with nothing.
  it.skipIf(isForkTree(root))("mounts every page and route handler of every entity in the full build", () => {
    const mounted = new Set(Object.keys(generateMounts(root, "edge8")));
    const manifest = loadManifest(root);
    const walk = (dir) =>
      !fs.existsSync(dir)
        ? []
        : fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const expected = [];
    for (const name of installedEntities(root, "edge8")) {
      const target = manifest.entities[name].target;
      for (const [kind, prefix] of [["routes", "app"], ["api", "app/api"]]) {
        const base = path.join(root, target, kind);
        for (const abs of walk(base)) {
          if (!/^(page\.tsx|route\.ts)$/.test(path.basename(abs))) continue;
          expected.push(`${prefix}/${path.relative(base, abs).split(path.sep).join("/")}`);
        }
      }
    }
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.filter((p) => !mounted.has(p))).toEqual([]);
  });

  it("generates no page under a shell it drops", () => {
    // A dropped shell with a page still under it would be a build error; the
    // two decisions come from the same installed set, so they cannot disagree.
    const files = Object.keys(generateMounts(root, "minimal"));
    expect(files.some((f) => f.startsWith("app/team/"))).toBe(false);
  });

  // The team entity owns the surface's sign-in group layout too, so a page
  // another entity mounts in that group (company-os's join page) would sit under
  // no layout in a build without team. The generator drops the whole surface,
  // (auth) included, not only the (dashboard) shell.
  it("drops the sign-in group with the shell, though another entity mounts a page there", () => {
    const JOIN_PAGE = "app/team/(auth)/join/[token]/page.tsx";
    expect(Object.keys(generateMounts(root, "edge8"))).toContain(JOIN_PAGE);
    const installed = installedEntities(root, "minimal");
    expect(installed.has("company-os")).toBe(true);
    expect(installed.has("team")).toBe(false);
    const files = Object.keys(generateMounts(root, "minimal"));
    expect(files.filter((f) => f.startsWith("app/team/(auth)/"))).toEqual([]);
  });
});

describe("cron and API mounts never read through the fetch cache", () => {
  // From 19 to 25 Sep 2026 the onboarding cron read its rows from Next's Data
  // Cache: a stale row sent the Day 8 survey every morning and later promoted a
  // hire, with the congratulations email, twice. Its mount had force-dynamic
  // but no fetchCache, and force-dynamic does not stop supabase-js reads being
  // cached. A default in the generator means a new cron cannot forget it.
  const files = generateMounts(root, "edge8");
  const serverMounts = Object.entries(files).filter(([p]) => p.startsWith("app/api/"));

  it("gives every cron and API mount force-no-store", () => {
    const missing = serverMounts.filter(([, src]) => !/export const fetchCache = /.test(src)).map(([p]) => p);
    expect(serverMounts.length).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });

  it("covers the cron whose stale read repeated the Day 60 promotion", () => {
    expect(files["app/api/cron/onboarding-cycle/route.ts"]).toContain('export const fetchCache = "force-no-store";');
  });

  it("leaves pages to their entity's own declaration", () => {
    // Pages prerender (the blog), and a client-wide no-store broke that build in
    // #1628; the default stops at app/api/.
    const page = files["app/team/(dashboard)/onboarding/page.tsx"];
    expect(page).toBeDefined();
    expect(page).not.toContain("fetchCache");
  });
});

// W.169.4. A page can carry what another entity provides without requiring it:
// the entity asks for a slot in its mounts.ts, and the generated mount wraps the
// page and passes app/shell.ts's value in. The entity never names the provider.
describe("page slots", () => {
  it("reads a mount's slots", () => {
    expect(parseMount('    segment: { dynamic: "force-dynamic" },\n    slots: { inboxLine: "InboxLine" },')).toMatchObject({
      slots: { inboxLine: "InboxLine" },
    });
  });

  it("wraps a page that takes a slot and passes the shell's value, re-exporting the rest", () => {
    const src = renderMount({ specifier: "@/entities/x/routes/team/p/page", symbols: ["default", "metadata"], slots: { inboxLine: "InboxLine" } });
    expect(src).toContain('import Body from "@/entities/x/routes/team/p/page";');
    expect(src).toContain('import { InboxLine } from "@/app/shell";');
    expect(src).toContain('export { metadata } from "@/entities/x/routes/team/p/page";');
    expect(src).toContain('export default function Page(props: Omit<ComponentProps<typeof Body>, "inboxLine">) {');
    expect(src).toContain("return <Body {...props} inboxLine={InboxLine} />;");
    expect(src).not.toContain("export { default");
  });

  it("gives My Week the Inbox line in the full catalogue", () => {
    const mount = generateMounts(root, "edge8")["app/team/(dashboard)/my-week/page.tsx"];
    expect(mount).toContain("inboxLine={InboxLine}");
  });
});

// A deployment's `unmounted` leaves routes of an installed entity out of app/.
describe("a deployment's unmounted routes", () => {
  const manifest = { entities: { site: { target: "entities/site" } } };
  const mount = (rest) => ({ entity: "site", specifier: `@/entities/site/${rest}` });
  const deployment = (unmounted) => ({ file: "deployments/test.json", unmounted });

  it("matches a directory, a file, and nothing that only shares a prefix", () => {
    const match = unmountedMatcher(manifest, new Set(["site"]), deployment({ site: ["routes/blog", "routes/sitemap"] }));
    expect(match(mount("routes/blog/page"))).toBe(true);
    expect(match(mount("routes/blog/[pillar]/page"))).toBe(true);
    expect(match(mount("routes/sitemap"))).toBe(true);
    expect(match(mount("routes/blogroll/page"))).toBe(false);
    expect(() => match.assertAllUsed()).not.toThrow();
  });

  // A page-file entry is the file case above,
  // and it leaves the pages beneath it mounted.
  it("matches a page file alone and keeps the pages beneath it", () => {
    const match = unmountedMatcher(manifest, new Set(["site"]), deployment({ site: ["routes/team/(dashboard)/revenue/page"] }));
    expect(match(mount("routes/team/(dashboard)/revenue/page"))).toBe(true);
    expect(match(mount("routes/team/(dashboard)/revenue/leads/page"))).toBe(false);
    expect(match(mount("routes/team/(dashboard)/revenue/layout"))).toBe(false);
    expect(() => match.assertAllUsed()).not.toThrow();
  });

  it("refuses an entry that matches no route, so the list cannot rot", () => {
    const match = unmountedMatcher(manifest, new Set(["site"]), deployment({ site: ["routes/gone"] }));
    match(mount("routes/blog/page"));
    expect(() => match.assertAllUsed()).toThrow(/site: routes\/gone/);
  });

  // The first match wins, so an entry nested under another is never reached.
  it("refuses an entry nested under another, which no route can reach", () => {
    const match = unmountedMatcher(manifest, new Set(["site"]), deployment({ site: ["routes/blog", "routes/blog/archive"] }));
    match(mount("routes/blog/page"));
    match(mount("routes/blog/archive/page"));
    expect(() => match.assertAllUsed()).toThrow(/site: routes\/blog\/archive/);
  });

  it("refuses to unmount routes of an entity the build does not install", () => {
    expect(() => unmountedMatcher(manifest, new Set(), deployment({ site: ["routes/blog"] }))).toThrow(/does not install/);
  });
});

// A.86 (ADR 0027): the outbox drain and the delivery watchdog are routines the
// kernel declares, so every deployment mounts, schedules and registers them,
// whichever entities it installs. The minimal deployment has neither hiring
// nor its driver, which until A.86 was the only full sweep of the outbox.
describe("kernel routines are in every deployment", () => {
  const KERNEL_ROUTINES = ["/api/cron/event-deliveries/", "/api/cron/event-outbox/"];

  it("mounts a routine under kernel/<pkg>/crons/ as an entity's routine is mounted", () => {
    expect(appPathOf("kernel/events/crons/event-outbox.ts")).toBe("app/api/cron/event-outbox/route.ts");
    // The kernel serves routines only: a page or an API file under it is not a route.
    expect(appPathOf("kernel/events/routes/admin/page.tsx")).toBeNull();
    expect(cronBodyOf('export { GET } from "@/kernel/events/crons/event-outbox";')).toEqual({ owner: "kernel", rel: "kernel/events/crons/event-outbox.ts" });
    expect(cronBodyOf('export { GET } from "@/entities/hiring/crons/hiring-driver";')).toEqual({ owner: "hiring", rel: "entities/hiring/crons/hiring-driver.ts" });
  });

  it.each(["edge8", "minimal"])("%s mounts, schedules and registers both", (name) => {
    const installed = installedEntities(root, name);
    const mounts = generateMounts(root, name);
    for (const p of KERNEL_ROUTINES) {
      const file = `app${p}route.ts`;
      expect(mounts[file], file).toContain(`export { GET } from "@/kernel/events/crons/${p.split("/")[3]}";`);
    }
    const crons = JSON.parse(renderVercelJson(root, installed)).crons.map((c) => c.path);
    expect(crons).toEqual(expect.arrayContaining(KERNEL_ROUTINES));
    const scheduled = scheduledCronModules(root, installed).filter((c) => c.entity === "kernel").map((c) => c.path);
    expect(scheduled).toEqual(KERNEL_ROUTINES);
    const registry = JSON.parse(renderAutomations(root, installed)).filter((a) => a.entity === "kernel").map((a) => a.path);
    expect(registry).toEqual(KERNEL_ROUTINES);
  });

  it("minimal installs no hiring, so the kernel's drain is the only one it has", () => {
    const installed = installedEntities(root, "minimal");
    expect(installed.has("hiring")).toBe(false);
    expect(installed.has("company-os")).toBe(true);
    const crons = JSON.parse(renderVercelJson(root, installed)).crons.map((c) => c.path);
    expect(crons).not.toContain("/api/cron/hiring-driver/");
    expect(crons).toContain("/api/cron/event-outbox/");
  });
});

// The App shares /workflows with the marketing site (next.config.mjs,
// SITE_SECTIONS): the site serves the folder and the App keeps the private
// libraries. A page or public file this deployment held anywhere else under it
// would be served on the public domain straight from here, shadowing the
// marketing site's page, while its App-host address sent visitors to www.
describe("a folder shared with the marketing site", () => {
  const sections = Object.entries(SITE_SECTIONS);
  const outside = (subs, rel) => !subs.some((sub) => rel === sub || rel.startsWith(`${sub}/`));

  it("names at least one folder", () => {
    expect(sections.length).toBeGreaterThan(0);
  });

  it("mounts only its layout and the App's sub-paths", () => {
    const mounted = Object.keys(generateMounts(root, "edge8"));
    for (const [folder, subs] of sections) {
      const stray = mounted
        .filter((f) => f.startsWith(`app/${folder}/`) && f !== `app/${folder}/layout.tsx`)
        .filter((f) => outside(subs, f.slice(`app/${folder}/`.length)));
      expect(stray).toEqual([]);
    }
  });

  it("keeps no public file outside the App's sub-paths", () => {
    for (const [folder, subs] of sections) {
      const dir = path.join(root, "public", folder);
      // Dotfiles (a Finder .DS_Store) are never served as pages.
      const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => !name.startsWith(".")) : [];
      const stray = names.filter((name) => outside(subs, name));
      expect(stray).toEqual([]);
    }
  });
});
