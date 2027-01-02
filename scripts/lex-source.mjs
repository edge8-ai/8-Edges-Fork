// Tells the code of a source file from its comments and its strings, for a gate
// that has to know which of the three a match sits in. stripComments in
// check-entity-imports.mjs only drops the comments, and it reads a template as
// one string, so a query inside `${...}` would pass for text.
//
// It is a scanner and not a parser: it tells a regular expression from a
// division by what comes before the slash. A quote that is not closed on its
// line, such as an apostrophe in the text of a page, is an ordinary character.

const BEFORE_REGEX = /[(,=:[!&|?{};+\-*%>~^]/;
const WORD_BEFORE_REGEX = /^(?:return|typeof|case|void|throw|in|of)$/;

/**
 * { code, strings, isText }. `code` is the source with its comments blanked,
 * every other character at the place it had. `strings` holds { at, text } for
 * each string and template, with \u0001 where a template had a `${...}`; the
 * strings inside one are listed on their own. `isText[i]` is 1 where the
 * character at i is the text of a string.
 */
export function lex(source) {
  const code = source.split("");
  const strings = [];
  const isText = new Uint8Array(source.length);

  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (code[i] !== "\n") code[i] = " ";
    return to;
  };

  /** Reads the template that opens at `at`, and answers where it ends. */
  function template(at) {
    let text = "";
    let i = at + 1;
    while (i < source.length && source[i] !== "`") {
      if (source[i] === "$" && source[i + 1] === "{") {
        i = scan(i + 2, true);
        text += "\u0001";
        continue;
      }
      const width = source[i] === "\\" ? 2 : 1;
      text += source.slice(i, i + width);
      isText.fill(1, i, i + width);
      i += width;
    }
    strings.push({ at, text });
    return i + 1;
  }

  /** The end of the quoted string that opens at `at`, or -1 when its line ends first. */
  function quoted(at) {
    let i = at + 1;
    while (i < source.length && source[i] !== source[at] && source[i] !== "\n") i += source[i] === "\\" ? 2 : 1;
    if (source[i] !== source[at]) return -1;
    strings.push({ at, text: source.slice(at + 1, i) });
    isText.fill(1, at + 1, i);
    return i + 1;
  }

  /** The end of the regular expression that opens at `at`, or -1 when its line ends first. */
  function regex(at) {
    let inClass = false;
    for (let i = at + 1; i < source.length && source[i] !== "\n"; i++) {
      if (source[i] === "\\") i++;
      else if (source[i] === "[") inClass = true;
      else if (source[i] === "]") inClass = false;
      else if (source[i] === "/" && !inClass) return i + 1;
    }
    return -1;
  }

  /** Reads code from `i` to the end, or to the bracket that closes a `${`. */
  function scan(i, inTemplate) {
    let depth = 0;
    let before = "";
    let word = "";
    while (i < source.length) {
      const c = source[i];
      if (c === "/" && source[i + 1] === "/") {
        const end = source.indexOf("\n", i);
        i = blank(i, end === -1 ? source.length : end);
        continue;
      }
      if (c === "/" && source[i + 1] === "*") {
        const end = source.indexOf("*/", i + 2);
        i = blank(i, end === -1 ? source.length : end + 2);
        continue;
      }
      let end = -1;
      if (c === "`") end = template(i);
      else if (c === '"' || c === "'") end = quoted(i);
      else if (c === "/" && (before === "" || BEFORE_REGEX.test(before) || WORD_BEFORE_REGEX.test(word))) end = regex(i);
      if (end !== -1) {
        i = end;
        before = c;
        word = "";
        continue;
      }
      if (c === "{") depth++;
      if (c === "}" && depth-- === 0 && inTemplate) return i + 1;
      if (/\S/.test(c)) {
        before = c;
        word = /[\w$]/.test(c) ? (/[\w$]/.test(source[i - 1] ?? "") ? word : "") + c : "";
      }
      i++;
    }
    return i;
  }

  scan(0, false);
  return { code: code.join(""), strings, isText };
}
