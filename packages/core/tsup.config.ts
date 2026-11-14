import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    // The `trustjudge` command (see "bin" in package.json).
    cli: "src/cli/bin.ts",
  },
  // Ship both ESM and CommonJS so older CommonJS Playwright projects can still require() us.
  format: ["esm", "cjs"],
  // Type declarations only for the library; the CLI is not imported by anyone.
  dts: { entry: { index: "src/index.ts" } },
  sourcemap: true,
  clean: true,
  target: "node20",
});
