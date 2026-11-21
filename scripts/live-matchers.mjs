// Live check: every matcher against a real judge, Claude Haiku 5.5, through
// the library's own AnthropicProvider. Each matcher gets one example that
// should pass and one that should fail, and the script prints every verdict.
//
//   pnpm live:matchers                  real calls, needs ANTHROPIC_API_KEY
//   pnpm live:matchers --dry-run        free: fake judge, no key, no network
//   pnpm live:matchers --only toMatchTone   one matcher only
//
// The failing examples are written to get past the free prechecks, so their
// verdict comes from the judge (precheck failures are covered by the unit
// tests and cost nothing). The dry run proves this before you spend anything.
//
// Cost: the first full live run (2026-11-21) made 16 calls with no retries
// and used 10,027 input and 1,470 output tokens, about $0.002.
//
// Privacy: the example texts below are sent to Anthropic. They are fixtures.

import { existsSync } from "node:fs";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { parseArgs } from "node:util";

const MODEL = "claude-haiku-5-5";
// Claude Haiku 5.5 list price per million tokens (prompts under 100K tokens).
const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };

const ORIGINAL =
  "hi my order hasnt arrived yet and i need it before the weekend, can you check where it is";
const GOOD =
  "Hello, my order hasn't arrived yet and I need it before the weekend. Could you please check where it is? Thank you.";

/**
 * One entry per matcher. `judgeCalls` is how many judge calls ONE example
 * makes: toBeImprovementOf asks in both reading orders, toBeWithinLengthOf
 * never calls the judge.
 */
const MATCHERS = [
  {
    name: "toSatisfyRubric",
    judgeCalls: 1,
    call: (core, output, opts) =>
      core.toSatisfyRubric(output, "is polite and professional", {
        ...opts,
        original: ORIGINAL,
      }),
    pass: GOOD,
    fail: "Where is my order? It still hasn't turned up and I need it before the weekend, so sort it out.",
  },
  {
    name: "toPreserveMeaningOf",
    judgeCalls: 1,
    call: (core, output, opts) =>
      core.toPreserveMeaningOf(output, ORIGINAL, opts),
    pass: GOOD,
    fail: "Hello, I would like to cancel my order, as I no longer need it. Thank you.",
  },
  {
    name: "toNotInventFactsFrom",
    judgeCalls: 1,
    call: (core, output, opts) =>
      core.toNotInventFactsFrom(output, ORIGINAL, opts),
    pass: GOOD,
    fail: "Hello, my order hasn't arrived yet and I need it before the weekend. I paid extra for express delivery, so could you please check where it is? Thank you.",
  },
  {
    name: "toKeepLanguageOf",
    judgeCalls: 1,
    call: (core, output, opts) => core.toKeepLanguageOf(output, ORIGINAL, opts),
    pass: GOOD,
    // Same Latin script as the original, so only the judge can catch it.
    fail: "Bonjour, ma commande n'est pas encore arrivée et j'en ai besoin avant le week-end. Pourriez-vous vérifier où elle se trouve ? Merci.",
  },
  {
    name: "toMatchLocale",
    judgeCalls: 1,
    call: (core, output, opts) => core.toMatchLocale(output, "en-GB", opts),
    pass: "Hello, my parcel hasn't arrived yet and I need it before the weekend. Could you please check where it is? You can reach me on my mobile. Thank you.",
    // American English that avoids the words the free precheck knows.
    fail: "Hi, my package hasn't arrived yet and I need it before the weekend. Could you please check where it is? You can text my cell phone, or just leave it at the curb. Thanks!",
  },
  {
    name: "toMatchTone",
    judgeCalls: 1,
    call: (core, output, opts) =>
      core.toMatchTone(output, "polite and professional", opts),
    pass: GOOD,
    fail: "Oh, great, my order still hasn't arrived. Really impressive. I need it before the weekend, so maybe someone could actually check where it is?",
  },
  {
    name: "toBeImprovementOf",
    judgeCalls: 2,
    call: (core, output, opts) =>
      core.toBeImprovementOf(output, ORIGINAL, "clearer and more polite", opts),
    pass: GOOD,
    fail: "order not here. need b4 weekend. check it",
  },
  {
    name: "toBeWithinLengthOf",
    judgeCalls: 0,
    call: (core, output) =>
      core.toBeWithinLengthOf(output, ORIGINAL, { maxRatio: 2 }),
    pass: GOOD,
    fail: `${GOOD} I have been a loyal customer for a long time and I always recommend your shop to friends and family, so I would really appreciate a quick reply.`,
  },
];

const { values: args } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    only: { type: "string" },
  },
});
const dryRun = args["dry-run"];

function log(message = "") {
  process.stdout.write(`${message}\n`);
}

function indent(text) {
  return text.replace(/^/gm, "    ");
}

/** Load the built core package, with a clear message if it is not built. */
async function loadCore() {
  const entry = fileURLToPath(
    new URL("../packages/core/dist/index.js", import.meta.url),
  );
  if (!existsSync(entry)) {
    throw new Error("packages/core is not built. Run `pnpm build` first.");
  }
  return import(pathToFileURL(entry).href);
}

/**
 * Wraps fetch to count HTTP requests (retries included) and add up the
 * token usage the Messages API reports, so the summary shows the real cost.
 */
function meteredFetch() {
  const meter = { requests: 0, input: 0, output: 0, pending: [] };
  const wrapped = async (url, init) => {
    meter.requests += 1;
    const response = await globalThis.fetch(url, init);
    meter.pending.push(
      response
        .clone()
        .json()
        .then(
          (body) => {
            meter.input += body?.usage?.input_tokens ?? 0;
            meter.output += body?.usage?.output_tokens ?? 0;
          },
          () => {},
        ),
    );
    return response;
  };
  return { meter, fetch: wrapped };
}

/**
 * A fake judge for the dry run, scripted to agree with the expectation, so
 * the dry run checks wiring and call counts rather than judgement.
 */
function fakeJudge(core, matcher, expected, output) {
  const score = expected === "pass" ? 0.9 : 0.1;
  return new core.FakeProvider((request) => {
    // toBeImprovementOf also asks with the output first, where its question
    // ("is B better than A?") points the other way, so a consistent judge
    // flips its score. A fake that does not is caught as position bias.
    const flipped =
      matcher.name === "toBeImprovementOf" &&
      request.user.indexOf(output) < request.user.indexOf(ORIGINAL);
    return JSON.stringify({
      reasoning: `fake judge: scripted to ${expected}`,
      score: flipped ? 1 - score : score,
    });
  });
}

/** Wraps a provider to count judge calls and the size of their prompts. */
function counted(provider) {
  const counter = { calls: 0, promptChars: 0 };
  return {
    counter,
    provider: {
      name: provider.name,
      model: provider.model,
      complete(request, options) {
        counter.calls += 1;
        counter.promptChars += request.system.length + request.user.length;
        return provider.complete(request, options);
      },
    },
  };
}

/** Did the verdict come out as the example expects? */
function judgeOutcome(matcher, expected, verdict) {
  if (verdict.status === "inconclusive") {
    return { ok: false, note: "inconclusive" };
  }
  if (verdict.status !== expected) {
    return { ok: false, note: `expected ${expected.toUpperCase()}` };
  }
  if (
    expected === "fail" &&
    matcher.judgeCalls > 0 &&
    verdict.stage !== "judge"
  ) {
    return {
      ok: false,
      note: `failed at the ${verdict.stage} stage, not the judge: fix the example`,
    };
  }
  return { ok: true, note: "" };
}

async function main() {
  const core = await loadCore();
  const selected = MATCHERS.filter(
    (matcher) => !args.only || matcher.name === args.only,
  );
  if (selected.length === 0) {
    throw new Error(
      `no matcher called ${args.only}. Choose one of: ${MATCHERS.map((m) => m.name).join(", ")}`,
    );
  }
  const planned = selected.reduce((sum, m) => sum + 2 * m.judgeCalls, 0);

  let meter;
  let liveProvider;
  if (!dryRun) {
    const metered = meteredFetch();
    meter = metered.meter;
    // Throws a clear error when ANTHROPIC_API_KEY is not set.
    liveProvider = new core.AnthropicProvider({
      model: MODEL,
      fetch: metered.fetch,
    });
  }

  log(
    dryRun
      ? `DRY RUN with a fake judge: no key, no network. A real run makes ${planned} judge calls to ${MODEL}.`
      : `Live run: ${planned} judge calls to ${MODEL}. Example texts are sent to Anthropic.`,
  );

  const rows = [];
  for (const matcher of selected) {
    for (const expected of ["pass", "fail"]) {
      const output = matcher[expected];
      const inner = dryRun
        ? fakeJudge(core, matcher, expected, output)
        : liveProvider;
      const { counter, provider } = counted(inner);
      // calibration: false because this script checks wiring and live
      // behaviour; `trustjudge calibrate` is the tool for calibration.
      const opts = { provider, calibration: false };

      const started = Date.now();
      let verdict;
      let result;
      try {
        verdict = await matcher.call(core, output, opts);
        result = judgeOutcome(matcher, expected, verdict);
      } catch (error) {
        result = {
          ok: false,
          note: `threw: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (counter.calls !== matcher.judgeCalls) {
        result = {
          ok: false,
          note: `${counter.calls} judge calls, planned ${matcher.judgeCalls}${result.note ? `; ${result.note}` : ""}`,
        };
      }

      const status = verdict ? verdict.status.toUpperCase() : "ERROR";
      const score =
        verdict?.score === undefined
          ? ""
          : ` score ${verdict.score.toFixed(2)}/${verdict.threshold.toFixed(2)}`;
      log();
      log(
        `${result.ok ? "OK  " : "MISS"}  ${matcher.name}  expected ${expected.toUpperCase()}, got ${status}${score}  (${counter.calls} call${counter.calls === 1 ? "" : "s"}, ${seconds}s)${result.note ? `  ${result.note}` : ""}`,
      );
      if (verdict) {
        log(indent(core.formatVerdict(verdict)));
      }
      rows.push({
        name: matcher.name,
        expected,
        status,
        calls: counter.calls,
        promptChars: counter.promptChars,
        ...result,
      });
    }
  }

  log();
  log("=== Summary");
  const width = Math.max(...rows.map((row) => row.name.length));
  for (const row of rows) {
    log(
      `${row.ok ? "OK  " : "MISS"}  ${row.name.padEnd(width)}  expected ${row.expected.toUpperCase().padEnd(4)}  got ${row.status.padEnd(12)}  ${row.note}`,
    );
  }
  const calls = rows.reduce((sum, row) => sum + row.calls, 0);
  const promptChars = rows.reduce((sum, row) => sum + row.promptChars, 0);
  log();
  log(`Judge calls: ${calls} (planned ${planned})`);
  if (dryRun) {
    // Billed input is higher than the prompt text alone: the API adds the
    // JSON output schema to every call (about 330 tokens each in practice).
    log(
      `Prompt text: ${promptChars} characters, about ${Math.round(promptChars / 4)} tokens, plus a few hundred per call for the output schema`,
    );
  }
  if (meter) {
    await Promise.all(meter.pending);
    const cost =
      (meter.input * PRICE_PER_MTOK.input +
        meter.output * PRICE_PER_MTOK.output) /
      1_000_000;
    log(
      `HTTP requests: ${meter.requests} (more than the judge calls means retries)`,
    );
    log(
      `Tokens: ${meter.input} input, ${meter.output} output (thinking included). About $${cost.toFixed(4)} at list price.`,
    );
  }
  const misses = rows.filter((row) => !row.ok).length;
  log(
    misses === 0
      ? "Every verdict matched its expectation."
      : `${misses} verdict(s) did not match. Read the judge reasoning above before changing anything.`,
  );
  process.exitCode = misses === 0 ? 0 : 1;
}

main().catch((error) => {
  log(`Stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
