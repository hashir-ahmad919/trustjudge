import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnthropicProvider,
  OllamaProvider,
  OpenAIProvider,
  toSatisfyRubric,
  TrustjudgeUsageError,
} from "../src";
import { JUDGE_REPLY_SCHEMA } from "../src/judge/parse";

// Every provider test uses a scripted fake fetch. No test here touches the network.

interface RecordedCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function fakeFetch(...replies: Array<Response | Error>) {
  const calls: RecordedCall[] = [];
  const fetch = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({
      url,
      headers: init.headers as Record<string, string>,
      // Providers always send a JSON string body.
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    });
    const reply = replies.shift();
    if (reply === undefined) {
      return Promise.reject(new Error("fakeFetch: no reply scripted"));
    }
    return reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(reply);
  };
  return { fetch, calls };
}

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), { status, headers });
}

const request = { system: "the system prompt", user: "the user prompt" };
const signal = new AbortController().signal;
const verdictJson = '{"reasoning":"Looks right.","score":0.9}';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("AnthropicProvider", () => {
  const anthropicReply = (
    content: unknown[],
    stop_reason = "end_turn",
    extra = {},
  ) => json({ type: "message", content, stop_reason, ...extra });

  it("sends a Messages API request with structured output, and returns the text", async () => {
    const { fetch, calls } = fakeFetch(
      anthropicReply([
        { type: "thinking", thinking: "" },
        { type: "text", text: verdictJson },
      ]),
    );
    const provider = new AnthropicProvider({ apiKey: "test-key", fetch });

    await expect(provider.complete(request, { signal })).resolves.toBe(
      verdictJson,
    );
    expect(provider.model).toBe("claude-sonnet-5-5");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "content-type": "application/json",
        "x-api-key": "test-key",
        "anthropic-version": "2026-10-21",
      },
      body: {
        model: "claude-sonnet-5-5",
        max_tokens: 16000,
        system: "the system prompt",
        messages: [{ role: "user", content: "the user prompt" }],
        output_config: {
          format: { type: "json_schema", schema: JUDGE_REPLY_SCHEMA },
        },
      },
    });
    // Sampling parameters are rejected by current models, and we do not enable fallbacks.
    expect(calls[0]?.body).not.toHaveProperty("temperature");
    expect(calls[0]?.body).not.toHaveProperty("fallbacks");
  });

  it("sends no effort by default, so the model uses its own", async () => {
    const { fetch, calls } = fakeFetch(
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const provider = new AnthropicProvider({ apiKey: "k", fetch });
    await provider.complete(request, { signal });

    expect(calls[0]?.body.output_config).not.toHaveProperty("effort");
    expect(calls[0]?.body).not.toHaveProperty("thinking");
    expect(provider.modelSettings).toBeUndefined();
  });

  it("sends an effort when set, and reports it as a model setting", async () => {
    const { fetch, calls } = fakeFetch(
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const provider = new AnthropicProvider({
      apiKey: "k",
      effort: "high",
      fetch,
    });
    await provider.complete(request, { signal });

    expect(calls[0]?.body.output_config).toEqual({
      format: { type: "json_schema", schema: JUDGE_REPLY_SCHEMA },
      effort: "high",
    });
    expect(provider.modelSettings).toEqual({ effort: "high" });
  });

  it("rejects an effort level the API does not have", () => {
    expect(
      () =>
        new AnthropicProvider({
          apiKey: "k",
          effort: "extreme" as unknown as "high",
        }),
    ).toThrow(
      new TrustjudgeUsageError(
        'AnthropicProvider: effort must be one of low, medium, high, xhigh, max, got "extreme"',
      ),
    );
  });

  it("uses a custom model and base URL", async () => {
    const { fetch, calls } = fakeFetch(
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const provider = new AnthropicProvider({
      apiKey: "k",
      model: "claude-haiku-5-5",
      baseUrl: "https://proxy.example.com/",
      fetch,
    });
    await provider.complete(request, { signal });
    expect(calls[0]?.url).toBe("https://proxy.example.com/v1/messages");
    expect(calls[0]?.body.model).toBe("claude-haiku-5-5");
  });

  it("reports a refusal instead of returning an empty answer", async () => {
    const { fetch } = fakeFetch(
      anthropicReply([], "refusal", {
        stop_details: { type: "refusal", category: "cyber" },
      }),
    );
    const provider = new AnthropicProvider({ apiKey: "k", fetch });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      "anthropic judge declined to answer (refusal, cyber)",
    );
  });

  it("reports a reply cut off by max_tokens", async () => {
    const { fetch } = fakeFetch(
      anthropicReply([{ type: "text", text: '{"reas' }], "max_tokens"),
    );
    const provider = new AnthropicProvider({ apiKey: "k", fetch });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      /cut off by max_tokens/,
    );
  });

  it("retries a rate limit, honouring Retry-After", async () => {
    const { fetch, calls } = fakeFetch(
      json({ type: "error" }, 429, { "retry-after": "0" }),
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const provider = new AnthropicProvider({
      apiKey: "k",
      fetch,
      retryBaseMs: 1,
    });
    await expect(provider.complete(request, { signal })).resolves.toBe(
      verdictJson,
    );
    expect(calls).toHaveLength(2);
  });

  it("retries a network failure", async () => {
    const { fetch, calls } = fakeFetch(
      new TypeError("fetch failed"),
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const provider = new AnthropicProvider({
      apiKey: "k",
      fetch,
      retryBaseMs: 1,
    });
    await expect(provider.complete(request, { signal })).resolves.toBe(
      verdictJson,
    );
    expect(calls).toHaveLength(2);
  });

  it("gives up after maxRetries", async () => {
    const { fetch, calls } = fakeFetch(
      json({}, 503),
      json({}, 503),
      json({ error: { message: "overloaded" } }, 503),
    );
    const provider = new AnthropicProvider({
      apiKey: "k",
      fetch,
      retryBaseMs: 1,
    });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      'anthropic returned HTTP 503: {"error":{"message":"overloaded"}}',
    );
    expect(calls).toHaveLength(3);
  });

  it("does not retry an authentication error", async () => {
    const { fetch, calls } = fakeFetch(
      json({ type: "error", error: { type: "authentication_error" } }, 401),
    );
    const provider = new AnthropicProvider({
      apiKey: "bad",
      fetch,
      retryBaseMs: 1,
    });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      /HTTP 401/,
    );
    expect(calls).toHaveLength(1);
  });

  it("reads the key from ANTHROPIC_API_KEY, and fails loudly without one", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "from-env");
    expect(() => new AnthropicProvider()).not.toThrow();

    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(() => new AnthropicProvider()).toThrow(TrustjudgeUsageError);
    expect(() => new AnthropicProvider()).toThrow(
      /Set the ANTHROPIC_API_KEY environment variable/,
    );
  });

  it("works end to end inside a matcher", async () => {
    const { fetch } = fakeFetch(
      anthropicReply([{ type: "text", text: verdictJson }]),
    );
    const verdict = await toSatisfyRubric(
      "Dear customer, thanks.",
      "is polite",
      {
        provider: new AnthropicProvider({ apiKey: "k", fetch }),
      },
    );
    expect(verdict).toMatchObject({
      outcome: "pass",
      score: 0.9,
      judge: { provider: "anthropic", model: "claude-sonnet-5-5" },
    });
  });

  it("is cancelled by the matcher's timeout, giving an inconclusive verdict", async () => {
    const hangingFetch = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });
    const verdict = await toSatisfyRubric("text", "is polite", {
      provider: new AnthropicProvider({ apiKey: "k", fetch: hangingFetch }),
      timeoutMs: 20,
    });
    expect(verdict).toMatchObject({
      status: "inconclusive",
      outcome: "fail",
      reason: "judge timed out after 20 ms, and again on one retry",
    });
  });
});

describe("OpenAIProvider", () => {
  const chatReply = (
    message: Record<string, unknown>,
    finish_reason = "stop",
  ) =>
    json({
      choices: [{ finish_reason, message: { role: "assistant", ...message } }],
    });

  it("sends a Chat Completions request with strict JSON-schema output", async () => {
    const { fetch, calls } = fakeFetch(chatReply({ content: verdictJson }));
    const provider = new OpenAIProvider({
      model: "some-model",
      apiKey: "sk-test",
      fetch,
    });

    await expect(provider.complete(request, { signal })).resolves.toBe(
      verdictJson,
    );
    expect(calls[0]).toMatchObject({
      url: "https://api.openai.com/v1/chat/completions",
      headers: { authorization: "Bearer sk-test" },
      body: {
        model: "some-model",
        messages: [
          { role: "system", content: "the system prompt" },
          { role: "user", content: "the user prompt" },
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
    });
  });

  it("reports a refusal", async () => {
    const { fetch } = fakeFetch(
      chatReply({ content: null, refusal: "I can't help with that." }),
    );
    const provider = new OpenAIProvider({ model: "m", apiKey: "k", fetch });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      "openai judge declined to answer: I can't help with that.",
    );
  });

  it("reports a reply cut off by length", async () => {
    const { fetch } = fakeFetch(chatReply({ content: '{"rea' }, "length"));
    const provider = new OpenAIProvider({ model: "m", apiKey: "k", fetch });
    await expect(provider.complete(request, { signal })).rejects.toThrow(
      /cut off/,
    );
  });

  it("requires a model and a key", () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    expect(() => new OpenAIProvider({ model: "", apiKey: "k" })).toThrow(
      /pass \{ model \}/,
    );
    expect(() => new OpenAIProvider({ model: "m" })).toThrow(/OPENAI_API_KEY/);
  });
});

describe("OllamaProvider", () => {
  const ollamaReply = (content: string, done_reason = "stop") =>
    json({ message: { role: "assistant", content }, done: true, done_reason });

  it("sends a local chat request with JSON-schema format and temperature 0", async () => {
    vi.stubEnv("OLLAMA_HOST", "");
    const { fetch, calls } = fakeFetch(ollamaReply(verdictJson));
    const provider = new OllamaProvider({ model: "llama-judge", fetch });

    await expect(provider.complete(request, { signal })).resolves.toBe(
      verdictJson,
    );
    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:11434/api/chat",
      body: {
        model: "llama-judge",
        stream: false,
        messages: [
          { role: "system", content: "the system prompt" },
          { role: "user", content: "the user prompt" },
        ],
        format: JUDGE_REPLY_SCHEMA,
        options: { temperature: 0 },
      },
    });
  });

  it("honours OLLAMA_HOST, with or without a scheme", async () => {
    vi.stubEnv("OLLAMA_HOST", "gpu-box:9999");
    const { fetch, calls } = fakeFetch(ollamaReply(verdictJson));
    await new OllamaProvider({ model: "m", fetch }).complete(request, {
      signal,
    });
    expect(calls[0]?.url).toBe("http://gpu-box:9999/api/chat");
  });

  it("reports a reply cut off by length", async () => {
    const { fetch } = fakeFetch(ollamaReply('{"rea', "length"));
    await expect(
      new OllamaProvider({ model: "m", fetch }).complete(request, { signal }),
    ).rejects.toThrow(/cut off/);
  });

  it("requires a model", () => {
    expect(() => new OllamaProvider({ model: "" })).toThrow(/pass \{ model \}/);
  });
});
