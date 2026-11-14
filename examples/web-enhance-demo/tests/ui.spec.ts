import { expect, test, type Page } from "@playwright/test";

// LAYER 1: the page's own behaviour, with the AI stubbed.
//
// Nothing here calls a judge, and nothing depends on what an AI says. The
// /api/enhance endpoint is replaced with exactly the response each test
// needs, so every test is fast, free and the same on every run. This is where
// button states, loading, errors and "the user's text is never lost" belong.

const ORIGINAL = "pls send invoice asap";

async function openWith(page: Page, text = ORIGINAL) {
  await page.goto("/");
  const box = page.getByLabel("Message");
  await box.fill(text);
  return {
    box,
    enhance: page.getByRole("button", { name: "Enhance" }),
    undo: page.getByRole("button", { name: "Undo" }),
    error: page.getByRole("alert"),
    status: page.getByRole("status"),
  };
}

test("Enhance is disabled until there is something to enhance", async ({
  page,
}) => {
  await page.goto("/");
  const enhance = page.getByRole("button", { name: "Enhance" });
  await expect(enhance).toBeDisabled();

  await page.getByLabel("Message").fill("hello");
  await expect(enhance).toBeEnabled();

  await page.getByLabel("Message").fill("   ");
  await expect(enhance).toBeDisabled();
});

test("shows a loading state while the AI works, then the rewrite", async ({
  page,
}) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/enhance", async (route) => {
    await gate;
    await route.fulfill({ json: { rewrite: "Please send the invoice." } });
  });
  const { box, enhance, status } = await openWith(page);

  await enhance.click();
  const busy = page.getByRole("button", { name: "Enhancing…" });
  await expect(busy).toBeDisabled();
  await expect(box).toHaveAttribute("readonly", "");
  await expect(status).toHaveText("Enhancing your message…");

  release();
  await expect(box).toHaveValue("Please send the invoice.");
  await expect(enhance).toBeEnabled();
  await expect(box).not.toHaveAttribute("readonly", "");
});

test("sends the user's text, and only that, to the endpoint", async ({
  page,
}) => {
  let sent: unknown;
  await page.route("**/api/enhance", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { rewrite: "Please send the invoice." } });
  });
  const { box, enhance } = await openWith(page);

  await enhance.click();
  await expect(box).toHaveValue("Please send the invoice.");
  expect(sent).toEqual({ text: ORIGINAL });
});

test("Undo brings back the text from before the enhance", async ({ page }) => {
  await page.route("**/api/enhance", (route) =>
    route.fulfill({ json: { rewrite: "Please send the invoice." } }),
  );
  const { box, enhance, undo, status } = await openWith(page);
  await expect(undo).toBeHidden();

  await enhance.click();
  await expect(box).toHaveValue("Please send the invoice.");
  await expect(undo).toBeVisible();

  await undo.click();
  await expect(box).toHaveValue(ORIGINAL);
  await expect(undo).toBeHidden();
  await expect(status).toHaveText("Restored your original message.");
});

test.describe("the user's text is never lost", () => {
  const unchanged = async (page: Page) => {
    const { box, enhance, undo, error } = await openWith(page);
    await enhance.click();
    await expect(error).toHaveText(
      "Could not enhance your message. Your text is unchanged.",
    );
    await expect(box).toHaveValue(ORIGINAL);
    await expect(undo).toBeHidden();
    await expect(enhance).toBeEnabled();
  };

  test("when the server fails", async ({ page }) => {
    await page.route("**/api/enhance", (route) =>
      route.fulfill({ status: 500 }),
    );
    await unchanged(page);
  });

  test("when the network fails", async ({ page }) => {
    await page.route("**/api/enhance", (route) => route.abort());
    await unchanged(page);
  });

  test("when the AI returns nothing", async ({ page }) => {
    await page.route("**/api/enhance", (route) =>
      route.fulfill({ json: { rewrite: "   " } }),
    );
    await unchanged(page);
  });

  test("when the AI returns something that is not text", async ({ page }) => {
    await page.route("**/api/enhance", (route) =>
      route.fulfill({ json: { rewrite: 42 } }),
    );
    await unchanged(page);
  });
});

test("shortens a rewrite that is too long for the page, and Undo still restores the original", async ({
  page,
}) => {
  // The page itself does this, not the AI: it is why quality.spec.ts also
  // checks length through the UI.
  const tooLong = "word ".repeat(100).trim();
  await page.route("**/api/enhance", (route) =>
    route.fulfill({ json: { rewrite: tooLong } }),
  );
  const { box, enhance, undo } = await openWith(page);

  await enhance.click();
  await expect(box).toHaveValue(/…$/);
  expect([...(await box.inputValue())].length).toBeLessThanOrEqual(280);
  await expect(page.locator("#count")).toHaveText(/^2[0-9]{2} \/ 280$/);

  await undo.click();
  await expect(box).toHaveValue(ORIGINAL);
});
