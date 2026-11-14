/**
 * Stand-in for the LLM call your backend would make. It returns canned
 * rewrites so the example runs offline and gives the same answer every time.
 *
 * One entry is deliberately bad (it invents a statistic) to show what a
 * trustjudge failure looks like.
 */
const CANNED_REWRITES: Record<string, string> = {
  "pls send invoice asap":
    "Could you please send the invoice as soon as possible?",
  "We raised 200k from angels.": "We secured 200k in angel funding.",
  "bonjour, vous pouvez m'envoyer la facture ?":
    "Bonjour, pourriez-vous m'envoyer la facture, s'il vous plaît ?",
  "Our app is popular.": "Our app is loved by over 10,000 happy users.",
};

export function enhance(text: string): string {
  return CANNED_REWRITES[text] ?? text;
}
