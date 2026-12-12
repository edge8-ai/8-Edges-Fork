// Marketing, on the Admin and Team views alike (ADR 0013). Today requireRevenueAccess opens it to admins and to anyone with the revenue grant, which is the Revenue role.
// Read as text by scripts/gen-deployment.mjs; nothing imports this file. Every
// atom is held by whoever reaches its pages today, so declaring it changes
// nothing until the guard swap.
import type { EntityPermissions } from "@/kernel/identity/permission-declaration";

/** @generator */
export const permissions: EntityPermissions = {
  permissions: {
    "campaigns.marketing": "Run marketing: campaigns, broadcasts, audiences, brands, books, the calendar, the schedule and recaps",
    "campaigns.publish-social": "Publish posts to the company's Facebook Page through the Edge8 connector",
  },
  holders: {
    "campaigns.marketing": "admin, revenue",
    // Apart from campaigns.marketing on purpose: planning a post is every
    // marketer's, speaking in public as the company is granted by name.
    "campaigns.publish-social": "social-publisher",
  },
  roles: {
    "social-publisher": {
      "name": "Social publisher",
      "sentence": "Publishes posts to the company's Facebook Page from their own assistant, each after a preview and a 15-minute hold.",
      "atoms": "surface.team, campaigns.publish-social",
    },
  },
  routes: {
    "routes/admin/(dashboard)/revenue/marketing/audiences/[id]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/audiences/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/books/[slug]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/books/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/brands/[slug]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/brands/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/broadcasts/[id]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/broadcasts/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/calendar/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/[id]/assets/[assetId]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/[id]/kit/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/[id]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/guide/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/personal/[id]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/recaps/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/recurring/[id]/page": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/recurring/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/audiences/[id]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/audiences/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/books/[slug]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/books/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/brands/[slug]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/brands/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/broadcasts/[id]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/broadcasts/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/calendar/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/campaigns/[id]/assets/[assetId]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/campaigns/[id]/kit/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/campaigns/[id]/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/campaigns/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/guide/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/page": "campaigns.marketing",
    "routes/team/(dashboard)/revenue/marketing/recaps/page": "campaigns.marketing",
  },
  actions: {
    "lib/letter/actions": "campaigns.marketing",
    "lib/writer/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/audiences/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/brands/actions": "campaigns.marketing",
    // The brand page's Logo and Templates cards (campaign images, Mk.2).
    "routes/admin/(dashboard)/revenue/marketing/brands/visual-actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/broadcasts/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/broadcasts/missed-actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/broadcasts/send-actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/calendar/actions": "campaigns.marketing",
    // An entry's image library: make, list and select its versions (split from actions.ts).
    "routes/admin/(dashboard)/revenue/marketing/calendar/image-actions": "campaigns.marketing",
    // The image brief's note on what the brand's Style DNA decides (R3.343).
    "routes/admin/(dashboard)/revenue/marketing/calendar/style-dna-actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/[id]/assets/[assetId]/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/campaigns/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/personal/actions": "campaigns.marketing",
    // A personal email's approve, edit and cancel, moved out of the route (RT.1).
    "lib/personal/message-actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/recurring/actions": "campaigns.marketing",
    "routes/admin/(dashboard)/revenue/marketing/social-actions": "campaigns.marketing",
  },
  implies: {},
};
