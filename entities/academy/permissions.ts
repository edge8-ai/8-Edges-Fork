// The Academy's access declaration (ADR 0013). Read as text by
// scripts/gen-deployment.mjs; nothing imports this file.
//
// Two atoms. academy.learn is for a person's own courses, and a team login holds
// it: a manager is one too, so learning needs no wider scope. The narration
// route asks for it (api/academy/media). academy.manage is the Academy admin's:
// the connector asks for it, of the person its caller's token names
// (api/academy/mcp). Both are route handlers, which are neither pages nor
// actions, so neither is listed below.
//
// Admin holds neither. The kernel's Admin bundle must list exactly what the
// holders entries give `admin`, so an Admin holder here would change the kernel
// for a module a company may never install (entities/replenishment/permissions.ts
// is the same). The role below is granted in Settings → Access instead. The rows
// reach a database as a data-only migration written by `npm run access:sync` in
// the deployment that installs the Academy.
import type { EntityPermissions } from "@/kernel/identity/permission-declaration";

/** @generator */
export const permissions: EntityPermissions = {
  permissions: {
    "academy.learn": "Open the Academy and work through your own courses",
    "academy.manage": "Write and publish the Academy's courses",
  },
  holders: {
    "academy.learn": "team-member:own, academy-admin",
    "academy.manage": "academy-admin",
  },
  roles: {
    "academy-admin": {
      "name": "Academy admin",
      "sentence": "Looks after the Academy's courses: writes them, changes them and publishes them to learners.",
      "atoms": "surface.team, academy.learn, academy.manage",
    },
  },
  routes: {},
  actions: {},
  implies: {},
};
