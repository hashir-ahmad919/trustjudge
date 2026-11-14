import { systemPrompt, tagged, type PromptTemplate } from "./shared";

/** Prompt for `toMatchTone(tone)`. */
export const tonePrompt: PromptTemplate<{ tone: string; output: string }> = {
  id: "tone",
  version: "1",
  build: ({ tone, output }) => ({
    system: systemPrompt(
      [
        "You decide whether a piece of text matches a requested tone of voice.",
        'The tone description may list several qualities, including ones to avoid (for example "confident, not salesy"). Judge the text against all of them.',
      ],
      "A score of 1 means the text matches every part of the tone description. A score of 0 means it clearly does not match, or has the opposite tone.",
    ),
    user: [tagged("tone", tone), tagged("text_to_evaluate", output)].join(
      "\n\n",
    ),
  }),
};
