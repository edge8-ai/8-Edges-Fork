// edge8/no-unbounded-in (I2.297): a PostgREST `.in(column, list)` filter
// carries its list in the URL, so a list that grows with the data stops working
// once it passes a few hundred ids. On 30 Nov 2026 the team Inbox sent one
// person's 655 notification ids in one filter, PostgREST answered 400 Bad
// Request, and the whole page failed (T1.102).
//
// The rule cannot see how long a list will be, so it allows only the forms
// whose length is fixed where they are written, and flags the rest:
//
//  - a literal array with no spread: `.in("status", ["open", "done"])`
//  - an UPPER_CASE constant, bare or as a member: `.in("kind", NEEDS_YOU_KINDS)`
//  - any `.in()` inside a `mustPagesIn(...)` call, whose callback receives
//    slices of at most IN_CHUNK ids (kernel/data/read.ts)
//
// It runs at warn, and scripts/lint-warning-baseline.json holds the count of
// the calls it flagged on the day it landed, most of them bounded by a page
// size the rule cannot read. The count only goes down: a new flagged call fails
// the gate, so it goes through mustPagesIn instead. When the count reaches zero
// the rule is promoted to error.

const CONSTANT = /^[A-Z][A-Z0-9_]*$/;

/** Whether `node` is a list whose length is fixed where it is written. */
function isFixedList(node) {
  if (node.type === "ArrayExpression") return node.elements.every((el) => el !== null && el.type !== "SpreadElement");
  if (node.type === "Identifier") return CONSTANT.test(node.name);
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier") return CONSTANT.test(node.property.name);
  // `as const` and `satisfies` leave the list as written.
  if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression") return isFixedList(node.expression);
  return false;
}

/** Whether `node` sits inside a `mustPagesIn(...)` call, which hands its callback chunks of ids. */
function insideChunkedRead(node) {
  for (let at = node.parent; at; at = at.parent) {
    if (at.type === "CallExpression" && at.callee.type === "Identifier" && at.callee.name === "mustPagesIn") return true;
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: { description: "Flag a PostgREST .in() filter whose list can grow with the data (T1.102)." },
    schema: [],
    messages: {
      unbounded:
        ".in() carries its list in the URL, and a list that grows with the data fails past a few hundred ids (T1.102). Read through mustPagesIn from @/kernel/data/read, or pass a literal array or an UPPER_CASE constant.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier" || callee.property.name !== "in") return;
        const list = node.arguments[1];
        if (!list || isFixedList(list) || insideChunkedRead(node)) return;
        context.report({ node: list, messageId: "unbounded" });
      },
    };
  },
};

export default rule;
