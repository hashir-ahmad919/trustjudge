// Plain Node, CommonJS: what `require()` gives a consumer.

const assert = require("node:assert/strict");
const core = require("@trustjudge/core");
const {
  createTrustjudgeMatchers: playwrightMatchers,
} = require("@trustjudge/playwright");
const {
  createTrustjudgeMatchers: vitestMatchers,
} = require("@trustjudge/vitest");
const { runChecks } = require("./checks.cjs");

// `require` must load the CommonJS build from the installed package.
for (const name of ["core", "playwright", "vitest"]) {
  const file = require.resolve(`@trustjudge/${name}`);
  assert.match(
    file,
    new RegExp(
      `node_modules[\\\\/]@trustjudge[\\\\/]${name}[\\\\/]dist[\\\\/]index\\.cjs$`,
    ),
    `require of @trustjudge/${name} resolved to ${file}`,
  );
}

runChecks({
  core,
  playwright: { createTrustjudgeMatchers: playwrightMatchers },
  vitest: { createTrustjudgeMatchers: vitestMatchers },
  format: "CJS",
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
