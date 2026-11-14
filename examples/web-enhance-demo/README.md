# Example: testing an Enhance button, at two layers

A tiny page with a message box and an **Enhance** button. The button sends the text to a backend, which returns an AI rewrite (here a canned one, so the demo runs offline and gives the same answer every time). The page also shortens a rewrite that is too long for its 280 character limit.

```
public/index.html   the page: textarea, Enhance, Undo, status and error messages
server.ts           serves the page and POST /api/enhance
enhance.ts          the canned "AI" (two entries are deliberately awkward, see below)
tests/ui.spec.ts        layer 1: the page's behaviour, AI stubbed
tests/quality.spec.ts   layer 2: judged assertions through the UI
tests/judge.ts          sets up the judge for layer 2
```

## The two layers

This follows the strategy in the main README: judge AI quality once, at the API level, and test each client's UI deterministically. A judged assertion through a UI is for when **the client itself transforms the text**, which this page does.

| Layer                     | File              | What it checks                                                                                                                                                                                                                                                                      | AI                        | Judge          |
| ------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | -------------- |
| 1. UI behaviour           | `ui.spec.ts`      | Enhance disabled when empty; loading state; the request carries only the user's text; Undo; **the user's text is never lost** when the server fails, the network fails, or the AI returns nothing or a non-string; a long rewrite is shortened and Undo still restores the original | stubbed with `page.route` | none           |
| 2. Quality through the UI | `quality.spec.ts` | The text the user actually sees is faithful (length, no invented facts, meaning, tone); an invented statistic fails **without a judge call**; the client's shortening keeps the text within the limit                                                                               | the real (canned) backend | yes, see below |

Layer 1 is fast, free and identical on every run, because nothing depends on what an AI says. That is where button states, errors and "original text never lost" belong.

The two canned entries that make layer 2 interesting:

- `Our app is popular.` comes back as "Our app is loved by over 10,000 happy users." The free precheck catches the invented number before any judge is asked.
- `write about our launch` comes back longer than 280 characters. The user sees the **client's** shortened version, so that is what the test reads.

## Run it

From the repo root, once:

```sh
pnpm install
pnpm build
pnpm --filter @trustjudge/playwright exec playwright install chromium
```

Then:

```sh
pnpm --filter example-web-enhance-demo test
```

Playwright starts the page for you (`webServer` in `playwright.config.ts`, port 4173). To look at it yourself, run `pnpm --filter example-web-enhance-demo start` and open http://127.0.0.1:4173.

## About the judge

By default layer 2 uses a `FakeProvider` that always agrees, so the demo is offline and free. That means `toPreserveMeaningOf` and `toMatchTone` only show the wiring here. The length and invented-facts checks are real, and so is everything in layer 1.

To judge for real:

```sh
TRUSTJUDGE_DEMO_PROVIDER=anthropic ANTHROPIC_API_KEY=... pnpm --filter example-web-enhance-demo test
```

Matcher inputs are then sent to Anthropic. These are fixtures, but never point this setup at real user data. Before trusting a real judge, calibrate it (see the main README).

## Do the tests really catch bugs?

They were checked by breaking the page on purpose. With the page wiping the text on an error, 4 layer 1 specs fail. With the 280 limit removed, 2 specs fail. It is a good habit to do the same to your own suite.
