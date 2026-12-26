// Sales' access declaration (ADR 0013). Read as text by
// scripts/gen-deployment.mjs; nothing imports this file.
//
// Three atoms. sales.work is every opportunity on the pipeline, whoever holds
// it: a customer who rings reaches anyone, so there is no narrower scope.
// Working in Sales is also what puts someone on a rota (data/rota.ts).
// sales.refer is any teammate's: pass a customer on, and see how their own
// referrals went. sales.rules is how the company sells: its profile, rotas and
// targets, and handing one person's work to another.
//
// Admin holds none of them, as in entities/replenishment/permissions.ts: the
// kernel's Admin bundle would have to change for a module a company may never
// install. The two roles below are granted in Settings → Access instead. The
// rows reach a database as a data-only migration written by `npm run
// access:sync` in the deployment that installs Sales.
import type { EntityPermissions } from "@/kernel/identity/permission-declaration";

/** @generator */
export const permissions: EntityPermissions = {
  permissions: {
    "sales.refer": "Pass a customer on to Sales and see how your own referrals went",
    "sales.rules": "Set how Sales runs: its profile, rotas and targets, and hand work over",
    "sales.work": "Work the sales pipeline: every opportunity, its contacts and its follow-ups",
  },
  holders: {
    "sales.refer": "team-member:own",
    "sales.rules": "sales-manager",
    "sales.work": "sales-manager, salesperson",
  },
  roles: {
    "sales-manager": {
      "name": "Sales manager",
      "sentence": "Runs Sales: sets the pipeline's stages, rotas and targets, hands work over, and works opportunities too.",
      "atoms": "surface.admin, sales.work, sales.rules",
    },
    "salesperson": {
      "name": "Salesperson",
      "sentence": "Works the sales pipeline: takes new enquiries, follows them up and moves them on.",
      "atoms": "surface.admin, sales.work",
    },
  },
  routes: {},
  actions: {},
  implies: {},
};
