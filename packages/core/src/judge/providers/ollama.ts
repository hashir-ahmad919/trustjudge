import { TrustjudgeUsageError } from "../../errors";
import { JUDGE_REPLY_SCHEMA } from "../parse";
import type { JudgeProvider, JudgeRequest } from "../provider";
import { postJson, type FetchLike } from "./http";

export interface OllamaProviderOptions {
  /** A model you have pulled locally, e.g. from `ollama list`. Required. */
  model: string;
  /** Defaults to the OLLAMA_HOST environment variable, then http://127.0.0.1:11434. */
  baseUrl?: string;
  /** Retries for server errors and network failures. Defaults to 2. */
  maxRetries?: number;
  /** For tests. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** For tests. First retry delay in ms; defaults to 1000. */
  retryBaseMs?: number;
}

/**
 * Judge with a local model through Ollama. Free, and nothing leaves your
 * machine, which makes it the recommended provider for sensitive projects.
 * Uses Ollama's JSON-schema output and temperature 0 for more repeatable verdicts.
 */
export class OllamaProvider implements JudgeProvider {
  readonly name = "ollama";
  readonly model: string;

  readonly #baseUrl: string;
  readonly #maxRetries: number;
  readonly #retryBaseMs: number;
  readonly #fetch: FetchLike;

  constructor(options: OllamaProviderOptions) {
    if (!options?.model) {
      throw new TrustjudgeUsageError(
        "OllamaProvider: pass { model }, one you have pulled with `ollama pull`.",
      );
    }
    this.model = options.model;
    // `||`, not `??`: a blank OLLAMA_HOST should fall back to the default too.
    this.#baseUrl = normaliseHost(
      options.baseUrl || process.env.OLLAMA_HOST || "http://127.0.0.1:11434",
    );
    this.#maxRetries = options.maxRetries ?? 2;
    this.#retryBaseMs = options.retryBaseMs ?? 1000;
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
  }

  async complete(
    request: JudgeRequest,
    options: { signal: AbortSignal },
  ): Promise<string> {
    const reply = await postJson(
      `${this.#baseUrl}/api/chat`,
      {
        model: this.model,
        stream: false,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        format: JUDGE_REPLY_SCHEMA,
        options: { temperature: 0 },
      },
      {
        provider: this.name,
        headers: {},
        signal: options.signal,
        fetch: this.#fetch,
        maxRetries: this.#maxRetries,
        retryBaseMs: this.#retryBaseMs,
      },
    );
    const message = (reply ?? {}) as {
      done_reason?: unknown;
      message?: { content?: unknown };
    };
    if (message.done_reason === "length") {
      throw new Error("ollama judge reply was cut off (done_reason: length)");
    }
    if (typeof message.message?.content !== "string") {
      throw new Error("ollama response has no message content");
    }
    return message.message.content;
  }
}

/** OLLAMA_HOST is often written without a scheme, e.g. "127.0.0.1:11434". */
function normaliseHost(host: string): string {
  const withScheme = /^https?:\/\//.test(host) ? host : `http://${host}`;
  return withScheme.replace(/\/+$/, "");
}
