import { judgeRequest, REWRITE_CONTEXT, type PromptTemplate } from "./shared";

/**
 * Prompt for `toKeepLanguageOf(original)`.
 *
 * v2: data blocks carry a per-request marker, so a text cannot close its
 * block and plant another (see `judgeRequest`). Same task wording as v1.
 */
export const keepLanguagePrompt: PromptTemplate<{
  original: string;
  output: string;
}> = {
  id: "keep-language",
  version: "2",
  build: ({ original, output }) =>
    judgeRequest({
      task: [
        REWRITE_CONTEXT,
        "Decide whether the rewrite is written in the same language as the original.",
        "Regional variants of one language count as the same language (for example British and American English).",
        "Ignore names, brands and technical terms that are commonly left untranslated.",
      ],
      scoring:
        "A score of 1 means the rewrite is entirely in the same language as the original. A score of 0 means it is in a different language. A rewrite that mixes languages scores in between, lower the more of it is in another language.",
      data: [
        ["original", original],
        ["rewrite", output],
      ],
    }),
};
