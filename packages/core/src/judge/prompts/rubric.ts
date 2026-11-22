import { judgeRequest, type PromptTemplate } from "./shared";

/**
 * Prompt for the generic `toSatisfyRubric(rubric, { original? })` matcher.
 *
 * v2: an optional ORIGINAL text, for rubrics that refer to the source the
 * output was produced from ("only recommends what the source notes support").
 * Without an original the wording is the same as v1.
 *
 * v3: data blocks carry a per-request marker, so the text to evaluate cannot
 * close its block and plant a fake rubric (see `judgeRequest`). Same task
 * wording as v2.
 */
export const rubricPrompt: PromptTemplate<{
  rubric: string;
  output: string;
  original?: string;
}> = {
  id: "rubric",
  version: "3",
  build: ({ rubric, output, original }) =>
    judgeRequest({
      task: [
        "You decide how well a piece of text satisfies a rubric.",
        ...(original === undefined
          ? []
          : [
              "The ORIGINAL text that the text to evaluate was produced from is given for context. The rubric may refer to it.",
            ]),
      ],
      scoring:
        "A score of 1 means the text fully satisfies the rubric. A score of 0 means it does not satisfy it at all.",
      data: [
        ["rubric", rubric],
        ...(original === undefined ? [] : [["original", original] as const]),
        ["text_to_evaluate", output],
      ],
    }),
};
