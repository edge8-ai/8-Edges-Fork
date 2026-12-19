// Words joined into a sentence's list: "June", "June and December",
// "May, June and December". No serial comma, as the product's copy writes it.
// Many files still carry their own copy of this line; they move here as they
// are touched, so the wording cannot drift between pages.

/** `["a", "b", "c"]` as "a, b and c"; one item alone, and nothing for none. */
export function andList(items: readonly string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
