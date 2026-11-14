import { describe, expect, it } from "vitest";
import { parseJudgeResponse } from "../src/judge/parse";

describe("parseJudgeResponse", () => {
  it("accepts a plain JSON object", () => {
    expect(parseJudgeResponse('{"reasoning": "Clear.", "score": 0.8}')).toEqual(
      {
        ok: true,
        score: 0.8,
        reasoning: "Clear.",
      },
    );
  });

  it("accepts a reply wholly wrapped in a ```json fence", () => {
    const raw = '```json\n{"reasoning": "Fine.", "score": 1}\n```';
    expect(parseJudgeResponse(raw)).toMatchObject({ ok: true, score: 1 });
  });

  it("ignores extra keys", () => {
    expect(
      parseJudgeResponse(
        '{"reasoning": "ok", "score": 0, "confidence": "high"}',
      ),
    ).toMatchObject({ ok: true, score: 0 });
  });

  it.each([
    ["empty reply", ""],
    ["prose", "The text looks great, I would give it 0.9"],
    [
      "JSON followed by chatter",
      '{"reasoning": "ok", "score": 0.9} Hope this helps!',
    ],
    ["chatter followed by JSON", 'Sure! {"reasoning": "ok", "score": 0.9}'],
    ["an array", '[{"reasoning": "ok", "score": 0.9}]'],
    ["null", "null"],
    ["missing score", '{"reasoning": "ok"}'],
    ["score as a string", '{"reasoning": "ok", "score": "0.9"}'],
    ["score above 1", '{"reasoning": "ok", "score": 9}'],
    ["negative score", '{"reasoning": "ok", "score": -0.1}'],
    ["missing reasoning", '{"score": 0.9}'],
    ["blank reasoning", '{"reasoning": "   ", "score": 0.9}'],
  ])("rejects %s", (_label, raw) => {
    expect(parseJudgeResponse(raw).ok).toBe(false);
  });
});
