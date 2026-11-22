import { expect as baseExpect, test } from "@playwright/test";
import { FakeProvider } from "@trustjudge/core";
import { createTrustjudgeMatchers } from "../src/index";

/** The text of one data block in a judge request. Block tags end in a per-request marker. */
const block = (user: string, name: string) =>
  new RegExp(`<${name}-([0-9a-f]{8})>\\n([\\s\\S]*?)\\n</${name}-\\1>`).exec(
    user,
  )?.[2];

// These specs use a real browser page (no server: the HTML is set inline).

const judge = new FakeProvider({ score: 0.9, reasoning: "Faithful." });
const expect = baseExpect.extend(createTrustjudgeMatchers({ provider: judge }));

test.describe("Locator support", () => {
  test("reads the current value of a textarea, not its initial HTML", async ({
    page,
  }) => {
    await page.setContent("<textarea>initial text</textarea>");
    await page.locator("textarea").fill("We secured 200k in angel funding.");

    await expect(page.locator("textarea")).toNotInventFactsFrom(
      "We raised 200k from angels.",
    );
    const sent = judge.calls.at(-1)?.user ?? "";
    baseExpect(sent).toContain("We secured 200k in angel funding.");
    baseExpect(sent).not.toContain("initial text");
  });

  test("checks the locale of what an Enhance button wrote into a textarea", async ({
    page,
  }) => {
    await page.setContent("<textarea></textarea>");
    await page
      .locator("textarea")
      .fill("Our colour range is in the centre of town.");
    await expect(page.locator("textarea")).toMatchLocale("en-GB");
    await page
      .locator("textarea")
      .fill("Our color range is in the center of town.");
    await baseExpect(
      expect(page.locator("textarea")).toMatchLocale("en-GB"),
    ).rejects.toThrow(/markers that do not belong to en-GB/);
  });

  test("judges what an Enhance button wrote against the text it started from", async ({
    page,
  }) => {
    const before = "pls send invoice asap";
    await page.setContent(`<textarea>${before}</textarea>`);
    await page
      .locator("textarea")
      .fill("Could you please send the invoice as soon as possible?");
    const contentJudge = new FakeProvider((request) =>
      JSON.stringify({
        reasoning: "ok",
        score: block(request.user, "text_a") === before ? 0.9 : 0.1,
      }),
    );
    await expect(page.locator("textarea")).toBeImprovementOf(
      before,
      "is more polite",
      {
        provider: contentJudge,
      },
    );
  });

  test("reads the value of an input", async ({ page }) => {
    await page.setContent('<input value="Thanks for your order!">');
    await expect(page.locator("input")).toBeWithinLengthOf("thx for order", {
      maxRatio: 2,
    });
  });

  test("reads rendered text from a contenteditable editor", async ({
    page,
  }) => {
    await page.setContent(
      '<div contenteditable="true"><p>First line.</p><p>Second line.</p></div>',
    );
    await expect(page.locator("[contenteditable]")).toSatisfyRubric(
      "has two sentences",
    );
    baseExpect(judge.calls.at(-1)?.user).toContain(
      "First line.\n\nSecond line.",
    );
  });

  test("an empty textarea fails at the precheck", async ({ page }) => {
    await page.setContent("<textarea></textarea>");
    const error = await expect(page.locator("textarea"))
      .toPreserveMeaningOf("Please send the invoice.")
      .catch((e: unknown) => e as Error);
    baseExpect(error).toBeInstanceOf(Error);
    baseExpect((error as Error).message).toContain("output is empty");
  });

  test("a full enhance-button flow", async ({ page }) => {
    // A tiny stand-in for a SaaS form whose "Enhance" button rewrites the field.
    await page.setContent(`
      <textarea aria-label="Message">pls send invoice asap</textarea>
      <button>Enhance</button>
      <script>
        document.querySelector("button").addEventListener("click", () => {
          setTimeout(() => {
            document.querySelector("textarea").value =
              "Could you please send the invoice as soon as possible?";
          }, 50);
        });
      </script>
    `);
    const field = page.getByRole("textbox", { name: "Message" });
    const original = await field.inputValue();

    await page.getByRole("button", { name: "Enhance" }).click();
    // Wait for the AI to finish with a normal Playwright assertion first:
    // trustjudge reads the Locator once and does not retry.
    await baseExpect(field).not.toHaveValue(original);

    await expect(field).toBeWithinLengthOf(original, { maxRatio: 4 });
    await expect(field).toNotInventFactsFrom(original);
    await expect(field).toPreserveMeaningOf(original);
    await expect(field).toMatchTone("polite, professional");
  });
});
