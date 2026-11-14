import {
  REWRITE_CONTEXT,
  systemPrompt,
  tagged,
  type PromptTemplate,
} from "./shared";

/** Prompt for `toPreserveMeaningOf(original)`. */
export const preserveMeaningPrompt: PromptTemplate<{
  original: string;
  output: string;
}> = {
  id: "preserve-meaning",
  version: "1",
  build: ({ original, output }) => ({
    system: systemPrompt(
      [
        REWRITE_CONTEXT,
        "Decide whether the rewrite preserves the meaning of the original.",
        "Changes to wording, grammar, tone, structure and length are fine.",
        "What matters is that every important point, request, fact, condition and caveat in the original is still in the rewrite, and that none of them has been changed, softened, exaggerated or reversed.",
        "Do not penalise added information here; that is checked separately. Only judge whether meaning was lost or changed.",
      ],
      "A score of 1 means all important meaning is preserved. A score around 0.5 means one important point was lost or changed. A score of 0 means the rewrite says something substantially different.",
    ),
    user: [tagged("original", original), tagged("rewrite", output)].join(
      "\n\n",
    ),
  }),
};
