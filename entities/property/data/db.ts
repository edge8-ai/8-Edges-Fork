import { companyOsUntyped } from "@/kernel/data/supabase";

/** property's own tables, which the generated types hold only once a deployment has them. */
export const propertyDb = companyOsUntyped;

/** A write that must have worked: what failed is in the log's words, and the caller says its own. */
export function mustWrite(res: { error: { message: string } | null }, what: string): void {
  if (res.error) throw new Error(`[property] ${what}: ${res.error.message}`);
}
