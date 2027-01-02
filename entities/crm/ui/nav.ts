// What this entity contributes to the Admin shell's navigation (ADR 0002).
// The shell owns the information architecture (kernel/shell/admin-ia.ts) and
// names the slots; this file names the rows that belong in them. Drop the entity
// from a deployment and these rows go with it.
import type { NavContribution } from "@/kernel/shell/nav";

export const adminNav: NavContribution[] = [
  { section: "Four Offices", group: "Revenue", subheading: "CRM", order: 10, items: [
    { label: "Cockpit", href: "/admin/revenue", ico: "◎", enabled: true },
    { label: "Deals", href: "/admin/revenue/deals", ico: "$", enabled: true },
    { label: "Coach Pipeline", href: "/admin/revenue/coaches", ico: "⚑", enabled: true },
    { label: "Leads", href: "/admin/revenue/leads", ico: "◉", enabled: true },
    { label: "Inquiries", href: "/admin/revenue/inquiries", ico: "☰", enabled: true },
    { label: "Companies", href: "/admin/revenue/companies", ico: "▣", enabled: true },
    { label: "Clients", href: "/admin/revenue/clients", ico: "★", enabled: true },
    { label: "Contacts", href: "/admin/contacts", ico: "⚇", enabled: true },
    { label: "Meeting Notes", href: "/admin/revenue/meetings", ico: "☰", enabled: true },
    { label: "Sales Intelligence", href: "/admin/revenue/sales-intelligence", ico: "◭", enabled: true },
  ] },
  { section: "Four Offices", group: "Revenue", subheading: "Commerce", order: 40, items: [
    { label: "Affiliates", href: "/admin/revenue/affiliates", ico: "%", enabled: true },
    { label: "Installs", href: "/admin/revenue/installs", ico: "⇩", enabled: true },
  ] },
  // Every agreement Edge8 signs (AG.1): clients', employees', contractors' and vendors'.
  { section: "Four Offices", group: "Operations", subheading: "Contractors", order: 50, items: [
    { label: "Agreements", href: "/admin/agreements", ico: "✎", enabled: true },
  ] },
  { section: "Workspace", group: "Settings", subheading: "Configuration", order: 10, items: [
    { label: "Pipelines", href: "/admin/settings/pipelines", ico: "⇶" },
  ] },
];
