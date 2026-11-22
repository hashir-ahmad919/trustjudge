// Helpers shared by the scripts in this folder: loading the built core
// package, reading golden sets that are not fully labelled yet, counting
// judge calls, metering real token usage, and turning tokens into a cost.

import { existsSync } from "node:fs";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

export const MODEL = "claude-haiku-5-5";
// Claude Haiku 5.5 list price per million tokens (prompts under 100K tokens).
export const PRICE_PER_MTOK = { input: 0.1, output: 0.5 };
// Measured on the first live run of live-matchers.mjs (2026-11-21): the API
// adds the JSON output schema to every call, and Haiku's replies (thinking
// included) averaged about 92 output tokens. Used for dry-run estimates only.
export const MEASURED = { schemaTokensPerCall: 330, outputTokensPerCall: 92 };

export function log(message = "") {
  process.stdout.write(`${message}\n`);
}

export function indent(text) {
  return text.replace(/^/gm, "    ");
}

/** Load the built core package, with a clear message if it is not built. */
export async function loadCore() {
  const entry = fileURLToPath(
    new URL("../packages/core/dist/index.js", import.meta.url),
  );
  if (!existsSync(entry)) {
    throw new Error("packages/core is not built. Run `pnpm build` first.");
  }
  return import(pathToFileURL(entry).href);
}

/**
 * Parse a golden set in which some cases have no "human" label yet. The
 * library's parser requires a label, so unlabelled cases get a placeholder
 * for validation only: everything else is checked exactly as
 * `trustjudge calibrate` would check it. Returns the cases with their real
 * label, or null where there is none. Throws GoldenSetError on problems.
 */
export function parsePartlyLabelled(core, text, file) {
  const labels = new Map();
  const filled = text
    .split(/\r?\n/)
    .map((line) => {
      if (line.trim() === "") {
        return line;
      }
      try {
        const record = JSON.parse(line);
        labels.set(record.id, record.human ?? null);
        return JSON.stringify({ ...record, human: record.human ?? "pass" });
      } catch {
        return line; // the parser reports it, with its line number
      }
    })
    .join("\n");
  return core
    .parseGoldenSet(filled, file)
    .map((golden) => ({ ...golden, human: labels.get(golden.id) ?? null }));
}

/**
 * Wraps fetch to count HTTP requests (retries included) and add up the
 * token usage the Messages API reports, so the summary shows the real cost.
 */
export function meteredFetch() {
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

/** Wraps a provider to count judge calls and the size of their prompts. */
export function counted(provider) {
  const counter = { calls: 0, promptChars: 0 };
  return {
    counter,
    provider: {
      name: provider.name,
      model: provider.model,
      ...(provider.modelSettings && { modelSettings: provider.modelSettings }),
      complete(request, options) {
        counter.calls += 1;
        counter.promptChars += request.system.length + request.user.length;
        return provider.complete(request, options);
      },
    },
  };
}

export function costOf(inputTokens, outputTokens) {
  return (
    (inputTokens * PRICE_PER_MTOK.input +
      outputTokens * PRICE_PER_MTOK.output) /
    1_000_000
  );
}

/** Print the real HTTP requests, tokens and cost once every reply is metered. */
export async function logUsage(meter) {
  await Promise.all(meter.pending);
  log(
    `HTTP requests: ${meter.requests} (more than the judge calls means retries)`,
  );
  log(
    `Tokens: ${meter.input} input, ${meter.output} output (thinking included). About $${costOf(meter.input, meter.output).toFixed(4)} at list price.`,
  );
}
