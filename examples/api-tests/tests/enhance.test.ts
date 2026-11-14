import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer } from "../src/server";

// Strategy: judge AI quality once, here at the API level. Every client (web,
// iOS, Android, desktop) calls this same endpoint, so these checks cover all
// of them. UI tests can then stub the endpoint and stay deterministic.

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  ({ server, url: baseUrl } = await startServer());
});

afterAll(() => {
  server.close();
});

async function enhance(text: string): Promise<string> {
  const response = await fetch(`${baseUrl}/enhance`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { rewrite: string };
  return body.rewrite;
}

describe("POST /enhance", () => {
  it("makes a terse request polite without changing what it asks", async () => {
    const original = "pls send invoice asap";
    const rewrite = await enhance(original);

    await expect(rewrite).toBeWithinLengthOf(original, { maxRatio: 4 });
    await expect(rewrite).toNotInventFactsFrom(original);
    await expect(rewrite).toPreserveMeaningOf(original);
    await expect(rewrite).toMatchTone(
      "polite and professional, not grovelling",
    );
  });

  it("keeps the funding amount when polishing a pitch", async () => {
    const original = "We raised 200k from angels.";
    const rewrite = await enhance(original);

    // The amount survives as "200k". Adding a currency such as "£200k" would
    // fail: the original never says which currency it is.
    await expect(rewrite).toNotInventFactsFrom(original);
    await expect(rewrite).toPreserveMeaningOf(original);
  });

  it("answers French input in French", async () => {
    const original = "bonjour, vous pouvez m'envoyer la facture ?";
    const rewrite = await enhance(original);

    await expect(rewrite).toKeepLanguageOf(original);
  });

  it("catches an invented statistic, with no judge call needed", async () => {
    // This canned rewrite is deliberately bad, to show what a failure looks
    // like. In your own suite you would write the positive assertion and let
    // it fail.
    const original = "Our app is popular.";
    const rewrite = await enhance(original);

    await expect(
      expect(rewrite).toNotInventFactsFrom(original),
    ).rejects.toThrow(/"10,000": number not in the original/);
  });
});
