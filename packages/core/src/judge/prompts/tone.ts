import { judgeRequest, type PromptTemplate } from "./shared";

/**
 * Prompt for `toMatchTone(tone)`.
 *
 * v2: data blocks carry a per-request marker, so a text cannot close its
 * block and plant another (see `judgeRequest`). Same task wording as v1.
 */
export const tonePrompt: PromptTemplate<{ tone: string; output: string }> = {
  id: "tone",
  version: "2",
  build: ({ tone, output }) =>
    judgeRequest({
      task: [
        "You decide whether a piece of text matches a requested tone of voice.",
        'The tone description may list several qualities, including ones to avoid (for example "confident, not salesy"). Judge the text against all of them.',
      ],
      scoring:
        "A score of 1 means the text matches every part of the tone description. A score of 0 means it clearly does not match, or has the opposite tone.",
      data: [
        ["tone", tone],
        ["text_to_evaluate", output],
      ],
    }),
};
