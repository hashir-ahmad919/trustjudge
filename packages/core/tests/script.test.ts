import { describe, expect, it } from "vitest";
import { checkSameScript, dominantScript } from "../src/prechecks/script";

describe("dominantScript", () => {
  it.each([
    ["Bonjour, voici notre offre.", "Latin"],
    ["Привет, вот наше предложение.", "Cyrillic"],
    ["Γεια σας, ορίστε η προσφορά μας.", "Greek"],
    ["مرحبا، هذا عرضنا.", "Arabic"],
    ["こんにちは、東京のオフィスです。", "Han/Kana"],
    ["你好，这是我们的报价。", "Han/Kana"],
    ["안녕하세요, 제안서입니다.", "Hangul"],
    ["नमस्ते, यह हमारा प्रस्ताव है।", "Devanagari"],
  ])("%s is %s", (text, script) => {
    expect(dominantScript(text)).toBe(script);
  });

  it("goes by the majority of letters, so a few brand names do not flip it", () => {
    expect(dominantScript("Мы используем Chatloop и Taskly каждый день.")).toBe(
      "Cyrillic",
    );
  });

  it("returns undefined when there are too few letters to tell", () => {
    expect(dominantScript("OK!")).toBeUndefined();
    expect(dominantScript("12345 !!!")).toBeUndefined();
  });
});

describe("checkSameScript", () => {
  it("fails when a Russian original comes back in Latin letters", () => {
    const result = checkSameScript(
      "Here is our offer.",
      "Вот наше предложение.",
    );
    expect(result).toEqual({
      ok: false,
      reason:
        "output is mostly Latin script, but the original is mostly Cyrillic script",
    });
  });

  it("passes when both share a script, even if the language differs (judge's job)", () => {
    expect(checkSameScript("Here is our offer.", "Voici notre offre.").ok).toBe(
      true,
    );
  });

  it("passes when either side is too short to tell", () => {
    expect(checkSameScript("OK", "Вот наше предложение.").ok).toBe(true);
  });
});
