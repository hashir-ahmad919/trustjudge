// Shared runtime checks, called by runtime-esm.mjs and runtime-cjs.cjs with
// the packages each one loaded. Written as CommonJS so both can use it on
// Node 20, which cannot require() an ES module.

const assert = require("node:assert/strict");
const { dirname } = require("node:path");

const MATCHERS = [
  "toSatisfyRubric",
  "toPreserveMeaningOf",
  "toNotInventFactsFrom",
  "toKeepLanguageOf",
  "toBeImprovementOf",
  "toMatchLocale",
  "toMatchTone",
  "toBeWithinLengthOf",
];

const ORIGINAL = "pls send the invoice by friday";
const FAITHFUL = "Could you please send the invoice by Friday?";
const INVENTED = "Could you please send the £500 invoice by Friday?";

/**
 * @param {{ core: any, playwright: any, vitest: any, format: string }} loaded
 */
async function runChecks({ core, playwright, vitest, format }) {
  const { FakeProvider } = core;

  // Every public export a user is told about is there.
  for (const name of [
    ...MATCHERS,
    "FakeProvider",
    "AnthropicProvider",
    "OpenAIProvider",
    "OllamaProvider",
    "formatVerdict",
    "calibrate",
    "loadGoldenSet",
    "judgeHash",
  ]) {
    assert.equal(typeof core[name], "function", `core.${name}`);
  }
  assert.ok(core.TrustjudgeUsageError.prototype instanceof Error);

  for (const [label, adapter] of [
    ["@trustjudge/playwright", playwright],
    ["@trustjudge/vitest", vitest],
  ]) {
    const matchers = adapter.createTrustjudgeMatchers({
      provider: new FakeProvider({ score: 1, reasoning: "ok" }),
    });
    assert.deepEqual(Object.keys(matchers).sort(), [...MATCHERS].sort(), label);
  }

  // Both adapters use the one installed copy of core, not a nested duplicate.
  const coreRoot = dirname(require.resolve("@trustjudge/core/package.json"));
  for (const adapter of ["@trustjudge/playwright", "@trustjudge/vitest"]) {
    const adapterDir = dirname(require.resolve(`${adapter}/package.json`));
    const theirCore = dirname(
      require.resolve("@trustjudge/core/package.json", { paths: [adapterDir] }),
    );
    assert.equal(
      theirCore,
      coreRoot,
      `${adapter} resolves its own copy of core`,
    );
  }

  // A judged matcher passes on a faithful rewrite.
  const agreeing = new FakeProvider({ score: 0.9, reasoning: "Same request." });
  const pass = await core.toPreserveMeaningOf(FAITHFUL, ORIGINAL, {
    provider: agreeing,
  });
  assert.equal(pass.status, "pass", pass.reason);
  assert.equal(pass.stage, "judge");
  assert.equal(agreeing.calls.length, 1);

  // An invented amount fails at the free deterministic check: no judge call.
  const unused = new FakeProvider({ score: 1, reasoning: "unused" });
  const invented = await core.toNotInventFactsFrom(INVENTED, ORIGINAL, {
    provider: unused,
  });
  assert.equal(invented.status, "fail", invented.reason);
  assert.equal(unused.calls.length, 0);

  // An unreadable judge reply is inconclusive and counts as a failure.
  const garbled = await core.toPreserveMeaningOf(FAITHFUL, ORIGINAL, {
    provider: new FakeProvider("I'd rate this highly!"),
  });
  assert.equal(garbled.status, "inconclusive");
  assert.equal(garbled.outcome, "fail");

  // The Vitest adapter works outside a runner too (Jest-style matcher context).
  const vitestMatchers = vitest.createTrustjudgeMatchers({
    provider: agreeing,
  });
  const ok = await vitestMatchers.toPreserveMeaningOf.call(
    { isNot: false },
    FAITHFUL,
    ORIGINAL,
  );
  assert.equal(ok.pass, true);
  const bad = await vitestMatchers.toNotInventFactsFrom.call(
    { isNot: false },
    INVENTED,
    ORIGINAL,
  );
  assert.equal(bad.pass, false);
  assert.match(bad.message(), /trustjudge toNotInventFactsFrom: FAIL/);

  console.log(`${format}: all runtime checks passed`);
}

module.exports = { runChecks };
