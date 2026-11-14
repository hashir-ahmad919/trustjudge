import { TrustjudgeUsageError } from "../../errors";
import { JUDGE_REPLY_SCHEMA } from "../parse";
import type { JudgeProvider, JudgeRequest } from "../provider";
import { postJson, requireApiKey, type FetchLike } from "./http";

export interface OpenAIProviderOptions {
  /** OpenAI model ID. Required: we do not guess a default. */
  model: string;
  /** Defaults to the OPENAI_API_KEY environment variable. */
  apiKey?: string;
  /** Defaults to "https://api.openai.com/v1". */
  baseUrl?: string;
  /** Retries for rate limits, server errors and network failures. Defaults to 2. */
  maxRetries?: number;
  /** For tests. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** For tests. First retry delay in ms; defaults to 1000. */
  retryBaseMs?: number;
}

/** Judge with an OpenAI model through the Chat Completions API, with strict JSON-schema output. */
export class OpenAIProvider implements JudgeProvider {
  readonly name = "openai";
  readonly model: string;

  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #maxRetries: number;
  readonly #retryBaseMs: number;
  readonly #fetch: FetchLike;

  constructor(options: OpenAIProviderOptions) {
    if (!options?.model) {
      throw new TrustjudgeUsageError(
        "OpenAIProvider: pass { model }, e.g. the model ID from your OpenAI account.",
      );
    }
    this.model = options.model;
    this.#apiKey = requireApiKey(
      options.apiKey,
      "OPENAI_API_KEY",
      "OpenAIProvider",
    );
    this.#baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(
      /\/+$/,
      "",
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
      `${this.#baseUrl}/chat/completions`,
      {
        model: this.model,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "trustjudge_verdict",
            strict: true,
            schema: JUDGE_REPLY_SCHEMA,
          },
        },
      },
      {
        provider: this.name,
        headers: { authorization: `Bearer ${this.#apiKey}` },
        signal: options.signal,
        fetch: this.#fetch,
        maxRetries: this.#maxRetries,
        retryBaseMs: this.#retryBaseMs,
      },
    );
    return readText(reply);
  }
}

interface ChatCompletion {
  choices?: Array<{
    finish_reason?: unknown;
    message?: { content?: unknown; refusal?: unknown };
  }>;
}

function readText(reply: unknown): string {
  const choice = ((reply ?? {}) as ChatCompletion).choices?.[0];
  if (!choice?.message) {
    throw new Error("openai response has no message");
  }
  if (
    typeof choice.message.refusal === "string" &&
    choice.message.refusal !== ""
  ) {
    throw new Error(
      `openai judge declined to answer: ${choice.message.refusal}`,
    );
  }
  if (choice.finish_reason === "length") {
    throw new Error("openai judge reply was cut off (finish_reason: length)");
  }
  if (typeof choice.message.content !== "string") {
    throw new Error("openai response message has no text content");
  }
  return choice.message.content;
}
