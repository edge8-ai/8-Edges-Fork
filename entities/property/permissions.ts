// Property's access declaration (ADR 0013). Read as text by
// scripts/gen-deployment.mjs; nothing imports this file.
//
// Three atoms. property.work is a person's own list and the work behind it: whose
// list it is comes from who they are (data/whose.ts), so it reaches nobody else's.
// property.lead is the teams and the whole, never one person's list.
// property.settings is what the agency decided: its rules, its thresholds, its
// groups and the login it reads through.
//
// Admin holds none of them, as in entities/sales/permissions.ts: the kernel's
// Admin bundle would have to change for a module a company may never install. The
// two roles below are granted in Settings → Access instead. The rows reach a
// database as a data-only migration written by `npm run access:sync` in the
// deployment that installs Property.
import type { EntityPermissions } from "@/kernel/identity/permission-declaration";

/** @generator */
export const permissions: EntityPermissions = {
  permissions: {
    "property.lead": "See how the property teams stand: what is open, what cannot wait and what changed this week",
    "property.settings": "Set how the property lists are judged: the rules, their days, the agency's groups and its connection",
    "property.work": "Work your own property list: what is open on the units you look after and what cannot wait",
  },
  holders: {
    "property.lead": "property-lead",
    "property.settings": "property-lead",
    "property.work": "property-manager:own, property-lead:own",
  },
  roles: {
    "property-lead": {
      "name": "Property lead",
      "sentence": "Leads the property teams: sees how each team stands, sets how the lists are judged, and works a list of their own.",
      "atoms": "surface.admin, property.work:own, property.lead, property.settings",
    },
    "property-manager": {
      "name": "Property manager",
      "sentence": "Looks after rentals: works their own list of what is open and what cannot wait.",
      "atoms": "surface.admin, property.work:own",
    },
  },
  routes: {},
  actions: {},
  implies: {},
};
