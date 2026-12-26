// The Supabase tables Sales owns: how a company sells, what its opportunities
// are about and with whom, what sales keeps beside each deal, what was logged,
// the targets and the rotas (supabase/migrations/20261223110000_sales_tables.sql).
export const SALES_TABLES: readonly string[] = [
  "sales_activity",
  "sales_opportunities",
  "sales_profiles",
  "sales_rota",
  "sales_subject_contacts",
  "sales_subjects",
  "sales_targets",
];
