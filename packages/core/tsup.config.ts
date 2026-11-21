import { defineConfig } from "tsup";

// Two builds, which tsup runs in parallel:
// - ESM: the library and the `trustjudge` CLI (see "bin"), sharing one chunk.
// - CommonJS: the library only, so older CommonJS Playwright projects can
//   still require() us. The CLI is started by Node itself and needs no
//   CommonJS copy.
// Neither build cleans dist: in parallel they would delete each other's
// files. The package's build script empties dist first instead.
const shared = {
  // Type declarations only for the library; the CLI is not imported by anyone.
  dts: { entry: { index: "src/index.ts" } },
  sourcemap: true,
  target: "node22",
} as const;

export default defineConfig([
  {
    ...shared,
    entry: { index: "src/index.ts", cli: "src/cli/bin.ts" },
    format: ["esm"],
  },
  {
    ...shared,
    entry: { index: "src/index.ts" },
    format: ["cjs"],
  },
]);
