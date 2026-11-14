import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import forbidden from "../forbidden-imports.json";

// Architecture rule: @trustjudge/core must never import a test framework.
// ESLint also enforces this in the editor. This test is the backstop that
// cannot be switched off with an eslint-disable comment.

const coreRoot = join(import.meta.dirname, "..");
const srcDir = join(coreRoot, "src");

/** Turn "@scope/name/deep/path" into "@scope/name", and "name/deep" into "name". */
function packageNameOf(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : (parts[0] ?? specifier);
}

function isForbidden(specifier: string): boolean {
  if (specifier.startsWith(".")) {
    return false;
  }
  const name = packageNameOf(specifier);
  const scope = name.startsWith("@") ? name.split("/")[0] : undefined;
  return (
    forbidden.packages.includes(name) ||
    (scope !== undefined && forbidden.scopes.includes(scope))
  );
}

/** Uses the TypeScript parser, so it sees static, type-only, dynamic and require() imports. */
function forbiddenImportsIn(source: string): string[] {
  const { importedFiles } = ts.preProcessFile(source, true, true);
  return importedFiles.map((file) => file.fileName).filter(isForbidden);
}

describe("core stays framework-free", () => {
  it("no file in packages/core/src imports a test framework", () => {
    const files = readdirSync(srcDir, {
      recursive: true,
      encoding: "utf8",
    }).filter((file) => /\.[cm]?[jt]sx?$/.test(file));
    expect(files.length).toBeGreaterThan(0);

    const violations = files.flatMap((file) => {
      const source = readFileSync(join(srcDir, file), "utf8");
      return forbiddenImportsIn(source).map(
        (specifier) =>
          `${relative(coreRoot, join(srcDir, file))} imports "${specifier}"`,
      );
    });

    expect(violations).toEqual([]);
  });

  it("core's runtime dependencies include no test framework", () => {
    const pkg = JSON.parse(
      readFileSync(join(coreRoot, "package.json"), "utf8"),
    ) as Record<string, Record<string, string> | undefined>;
    const runtimeDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
    ];
    expect(runtimeDeps.filter(isForbidden)).toEqual([]);
  });

  // Test the test: make sure the checker really catches each kind of import.
  it.each([
    ['import { test } from "@playwright/test";', "@playwright/test"],
    ['import type { Page } from "playwright-core";', "playwright-core"],
    ['import { expect } from "vitest";', "vitest"],
    ['const wdio = await import("webdriverio");', "webdriverio"],
    ['const { remote } = require("@wdio/cli");', "@wdio/cli"],
    ['export { describe } from "node:test";', "node:test"],
  ])("detects: %s", (source, specifier) => {
    expect(forbiddenImportsIn(source)).toEqual([specifier]);
  });

  it("allows ordinary imports", () => {
    expect(
      forbiddenImportsIn(
        'import { x } from "./local"; import fs from "node:fs"; import z from "zod";',
      ),
    ).toEqual([]);
  });
});
