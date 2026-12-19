import { RuleTester } from "eslint";
import { afterAll, describe, it } from "vitest";
import rule from "./no-unbounded-in.mjs";

// I2.297: each form the rule allows is fixed in length where it is written,
// and each form it flags can grow with the data (T1.102). These run on
// ESLint's own parser; the TypeScript forms (`as const`) are proved through the
// real config in scripts/eslint-config.test.mjs, which parses TypeScript.
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.afterAll = afterAll;

const tester = new RuleTester();
const unbounded = [{ messageId: "unbounded" }];

tester.run("no-unbounded-in", rule, {
  valid: [
    `db.from("tasks").select("id").in("status", ["open", "done"]);`,
    `db.from("notifications").select("id").in("kind", NEEDS_YOU_KINDS);`,
    `db.from("tasks").select("id").in("status", stages.OPEN_STAGES);`,
    `await mustPagesIn(ids, "what", (slice, from, to) => db.from("t").select("id").in("id", slice).order("id").range(from, to));`,
    // Not a filter call: a computed member or a method of another name.
    `obj["in"]("id", ids);`,
    `db.from("t").select("id").eq("id", id);`,
  ],
  invalid: [
    // The T1.102 shape: ids mapped from a read of up to a thousand rows.
    { code: `db.from("notification_reads").select("*").in("notification_id", rows.map((r) => r.id));`, errors: unbounded },
    { code: `db.from("people").select("id").in("id", ids);`, errors: unbounded },
    { code: `db.from("people").select("id").in("id", [...new Set(ids)]);`, errors: unbounded },
    { code: `db.from("people").select("id").in("id", [first, ...rest]);`, errors: unbounded },
    { code: `db.from("people").select("id").in("id", props.ids);`, errors: unbounded },
    // A helper other than mustPagesIn does not vouch for its list.
    { code: `await readAll(ids, (slice) => db.from("t").select("id").in("id", slice));`, errors: unbounded },
  ],
});
