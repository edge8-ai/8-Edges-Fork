// The nightly look at whether made-up rows and real rows are still held apart.
import type { Invariant } from "@/kernel/audit/invariants";
import { mustRows } from "@/kernel/data/read";
import { companyOsUntyped } from "@/kernel/data/supabase";

/**
 * company_os.practice_check() answers one line for each thing wrong: a table
 * with only part of what it needs, a row that points at the other world, a real
 * row that carries a practice id, a view or a function that would mix the two.
 * It must answer none.
 */
export function practiceRowsAreHeldApart(): Invariant {
  return {
    id: "practice-company",
    name: "Practice rows and real rows are held apart",
    check: async () => {
      // Untyped: the generated types learn a function once its migration is applied.
      const problems: string[] = mustRows(await companyOsUntyped.rpc("practice_check"), "practice_check");
      return problems.length === 0
        ? { ok: true, detail: "nothing wrong" }
        : { ok: false, detail: `${problems.length} problem${problems.length === 1 ? "" : "s"}: ${problems.slice(0, 5).join("; ")}` };
    },
  };
}
