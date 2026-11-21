import { TrustjudgeUsageError } from "../../errors";
import { JUDGE_REPLY_SCHEMA } from "../parse";
import type { JudgeProvider, JudgeRequest } from "../provider";
import type { ModelSettings } from "../settings";
import { postJson, requireApiKey, type FetchLike } from "./http";

/** Effort levels of the Messages API. Not every model supports every level. */
export const ANTHROPIC_EFFORTS = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export type AnthropicEffort = (typeof ANTHROPIC_EFFORTS)[number];

export interface AnthropicProviderOptions {
  /** Claude model ID. Defaults to "claude-sonnet-5-5". */
  model?: string;
  /**
   * How much the model thinks before answering. Unset means the model's own
   * default (for claude-haiku-5-5, "medium"). Part of the judge hash, so a
   * calibration made with one effort is stale under another, including
   * unset versus an explicit value that happens to equal the default.
   */
  effort?: AnthropicEffort;
  /** Defaults to the ANTHROPIC_API_KEY environment variable. */
  apiKey?: string;
  /** Defaults to "https://api.anthropic.com". */
  baseUrl?: string;
  /** Upper bound on the reply, thinking included. Defaults to 16000. */
  maxTokens?: number;
  /** Retries for rate limits, server errors and network failures. Defaults to 2. */
  maxRetries?: number;
  /** For tests. Defaults to the global fetch. */
  fetch?: FetchLike;
  /** For tests. First retry delay in ms; defaults to 1000. */
  retryBaseMs?: number;
}

/**
 * Judge with Claude through the Anthropic Messages API.
 *
 * Uses structured output so the API guarantees the {reasoning, score} JSON.
 * Deliberately does NOT enable automatic model fallback on refusal: a
 * calibrated judge must always be the same model, so a refusal is reported
 * (and becomes an inconclusive verdict) rather than silently answered by
 * another model.
 */
export class AnthropicProvider implements JudgeProvider {
  readonly name = "anthropic";
  readonly model: string;
  readonly modelSettings?: ModelSettings;

  readonly #effort: AnthropicEffort | undefined;
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #maxTokens: number;
  readonly #maxRetries: number;
  readonly #retryBaseMs: number;
  readonly #fetch: FetchLike;

  constructor(options: AnthropicProviderOptions = {}) {
    this.model = options.model ?? "claude-sonnet-5-5";
    const { effort } = options;
    if (
      effort !== undefined &&
      !(ANTHROPIC_EFFORTS as readonly string[]).includes(effort)
    ) {
      throw new TrustjudgeUsageError(
        `AnthropicProvider: effort must be one of ${ANTHROPIC_EFFORTS.join(", ")}, got ${JSON.stringify(effort)}`,
      );
    }
    this.#effort = effort;
    if (effort !== undefined) {
      this.modelSettings = { effort };
    }
    this.#apiKey = requireApiKey(
      options.apiKey,
      "ANTHROPIC_API_KEY",
      "AnthropicProvider",
    );
    this.#baseUrl = (options.baseUrl ?? "https://api.anthropic.com").replace(
      /\/+$/,
      "",
    );
    this.#maxTokens = options.maxTokens ?? 16_000;
    this.#maxRetries = options.maxRetries ?? 2;
    this.#retryBaseMs = options.retryBaseMs ?? 1000;
    this.#fetch = options.fetch ?? ((url, init) => fetch(url, init));
  }

  async complete(
    request: JudgeRequest,
    options: { signal: AbortSignal },
  ): Promise<string> {
    const reply = await postJson(
      `${this.#baseUrl}/v1/messages`,
      {
        model: this.model,
        max_tokens: this.#maxTokens,
        system: request.system,
        messages: [{ role: "user", content: request.user }],
        output_config: {
          format: { type: "json_schema", schema: JUDGE_REPLY_SCHEMA },
          // Only sent when set: unset leaves the model on its own default,
          // exactly as every calibration made before this option existed.
          ...(this.#effort !== undefined && { effort: this.#effort }),
        },
      },
      {
        provider: this.name,
        headers: {
          "x-api-key": this.#apiKey,
          "anthropic-version": "2026-10-21",
        },
        signal: options.signal,
        fetch: this.#fetch,
        maxRetries: this.#maxRetries,
        retryBaseMs: this.#retryBaseMs,
      },
    );
    return readText(reply);
  }
}

interface MessagesResponse {
  stop_reason?: unknown;
  stop_details?: { category?: unknown } | null;
  content?: unknown;
}

function readText(reply: unknown): string {
  const message = (reply ?? {}) as MessagesResponse;
  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category;
    throw new Error(
      `anthropic judge declined to answer (refusal${typeof category === "string" ? `, ${category}` : ""})`,
    );
  }
  if (message.stop_reason === "max_tokens") {
    throw new Error("anthropic judge reply was cut off by max_tokens");
  }
  if (!Array.isArray(message.content)) {
    throw new Error("anthropic response has no content");
  }
  // Thinking blocks may come first; the answer is in the text blocks.
  return message.content
    .filter(
      (block): block is { type: "text"; text: string } =>
        typeof block === "object" &&
        block !== null &&
        (block as { type?: unknown }).type === "text" &&
        typeof (block as { text?: unknown }).text === "string",
    )
    .map((block) => block.text)
    .join("");
}
