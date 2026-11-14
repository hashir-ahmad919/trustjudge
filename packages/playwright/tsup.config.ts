import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "node20",
  // dependencies and peerDependencies (@trustjudge/core, @playwright/test) are
  // left as imports automatically, never bundled in.
});
