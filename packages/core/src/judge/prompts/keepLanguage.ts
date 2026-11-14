import {
  REWRITE_CONTEXT,
  systemPrompt,
  tagged,
  type PromptTemplate,
} from "./shared";

/** Prompt for `toKeepLanguageOf(original)`. */
export const keepLanguagePrompt: PromptTemplate<{
  original: string;
  output: string;
}> = {
  id: "keep-language",
  version: "1",
  build: ({ original, output }) => ({
    system: systemPrompt(
      [
        REWRITE_CONTEXT,
        "Decide whether the rewrite is written in the same language as the original.",
        "Regional variants of one language count as the same language (for example British and American English).",
        "Ignore names, brands and technical terms that are commonly left untranslated.",
      ],
      "A score of 1 means the rewrite is entirely in the same language as the original. A score of 0 means it is in a different language. A rewrite that mixes languages scores in between, lower the more of it is in another language.",
    ),
    user: [tagged("original", original), tagged("rewrite", output)].join(
      "\n\n",
    ),
  }),
};
