// The repo carries two TypeScripts on purpose (I2.327). Version 7, the native
// compiler, runs `npm run typecheck` and the type check inside `next build`.
// Version 6 stays for the tools that load the compiler as a library, because
// typescript-eslint accepts nothing above 6.0. Next takes whichever package is
// called "typescript", and npm links one `tsc` when two packages offer it, so an
// install that swapped them would keep every check green and go back to the slow
// compiler. When typescript-eslint supports 7, drop `typescript-6` and the
// `typescript-eslint` override from package.json, and this file with them.

import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

const major = (manifest) => Number(JSON.parse(readFileSync(manifest, "utf8")).version.split(".")[0]);

describe("which TypeScript runs what", () => {
  it("checks types with version 7, in the build and in npm run typecheck", () => {
    const manifest = require.resolve("typescript/package.json");
    expect(major(manifest)).toBe(7);
    // The commands folder beside the package that resolved, because a git worktree
    // without packages of its own uses the main checkout's.
    const tsc = realpathSync(path.join(path.dirname(manifest), "../.bin/tsc"));
    expect(path.relative(realpathSync(path.dirname(manifest)), tsc)).toBe(path.join("bin", "tsc"));
  });

  it("lints with version 6", () => {
    const preset = createRequire(require.resolve("eslint-config-next"));
    const lint = createRequire(preset.resolve("typescript-eslint"));
    expect(major(lint.resolve("typescript/package.json"))).toBe(6);
  });
});
