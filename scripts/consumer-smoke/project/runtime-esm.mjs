// Plain Node, ES modules: what `import` gives a consumer.

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import * as core from "@trustjudge/core";
import { createTrustjudgeMatchers as playwrightMatchers } from "@trustjudge/playwright";
import { createTrustjudgeMatchers as vitestMatchers } from "@trustjudge/vitest";
import { runChecks } from "./checks.cjs";

// `import` must load the ESM build from the installed package.
for (const name of ["core", "playwright", "vitest"]) {
  const file = fileURLToPath(import.meta.resolve(`@trustjudge/${name}`));
  assert.match(
    file,
    new RegExp(
      `node_modules[\\\\/]@trustjudge[\\\\/]${name}[\\\\/]dist[\\\\/]index\\.js$`,
    ),
    `import of @trustjudge/${name} resolved to ${file}`,
  );
}

await runChecks({
  core,
  playwright: { createTrustjudgeMatchers: playwrightMatchers },
  vitest: { createTrustjudgeMatchers: vitestMatchers },
  format: "ESM",
});
