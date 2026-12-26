import { companyOsUntyped } from "@/kernel/data/supabase";

/** sales' own tables, which the generated types hold only once a deployment has them. */
export const salesDb = companyOsUntyped;

/** A write that must have worked: what failed is in the log's words, and the caller says its own. */
export function mustWrite(res: { error: { message: string } | null }, what: string): void {
  if (res.error) throw new Error(`[sales] ${what}: ${res.error.message}`);
}

/** Postgres' code for a row that is there already. */
export const isDuplicate = (error: { message: string } | null): boolean => (error as { code?: string } | null)?.code === "23505";
