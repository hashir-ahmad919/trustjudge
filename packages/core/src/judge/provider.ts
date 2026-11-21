import type { ModelSettings } from "./settings";

/**
 * What we send to a judge model. Kept as plain system + user text so every
 * provider (Anthropic, OpenAI, Ollama, fake) can map it to its own API.
 */
export interface JudgeRequest {
  system: string;
  user: string;
}

/**
 * A judge provider is a thin transport: it sends the prompt and returns the
 * model's raw text reply. It must NOT parse or interpret the reply. Core does
 * the strict parsing in one place, so a lenient adapter can never cause a
 * silent pass.
 */
export interface JudgeProvider {
  /** Short provider name, e.g. "anthropic" or "fake". Shown in failure messages. */
  readonly name: string;
  /** Model identifier. Shown in failure messages and recorded with calibrations. */
  readonly model: string;
  /**
   * Settings that change the judge's answers, e.g. `{ effort: "high" }`.
   * Part of the judge hash, so changing one makes a calibration stale. Leave
   * it out when the provider sends the model's defaults.
   */
  readonly modelSettings?: ModelSettings;
  /**
   * Send the request and resolve with the model's raw text reply.
   * The signal aborts when core gives up waiting (timeout). Providers should
   * pass it to their HTTP client so the request is cancelled.
   */
  complete(
    request: JudgeRequest,
    options: { signal: AbortSignal },
  ): Promise<string>;
}
