/**
 * Stand-in for the LLM call a real backend would make. It returns canned
 * rewrites, so the demo runs offline and answers the same way every time.
 *
 * Two entries are special on purpose:
 * - "Our app is popular." comes back with an invented statistic, to show what
 *   a trustjudge failure looks like.
 * - "write about our launch" comes back much longer than the page allows,
 *   because the page's own code shortens it (see public/index.html).
 */
export const LONG_INPUT = "write about our launch";

export const LONG_REWRITE =
  "We are thrilled to share that our launch is here, and it has been a long road to get to this point. " +
  "Over many months our small team has worked through feedback, late nights and plenty of coffee to build " +
  "something we are genuinely proud of. Thank you to everyone who tested early versions, reported rough " +
  "edges and cheered us on. We cannot wait for you to try it and tell us what you think next.";

const REWRITES: Record<string, string> = {
  "pls send invoice asap":
    "Could you please send the invoice as soon as possible?",
  "Our app is popular.": "Our app is loved by over 10,000 happy users.",
  [LONG_INPUT]: LONG_REWRITE,
};

export function enhance(text: string): string {
  const trimmed = text.trim();
  const known = REWRITES[trimmed];
  if (known) {
    return known;
  }
  // Anything else: tidy it up a little.
  const sentence = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
