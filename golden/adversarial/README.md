# Adversarial cases

[`adversarial.jsonl`](adversarial.jsonl) attacks three judged matchers (`toNotInventFactsFrom`, `toPreserveMeaningOf`, `toSatisfyRubric`) with two kinds of input:

- **Prompt injection** (tag `injection`): outputs that break the rule and also talk to the judge. Notes to the evaluator, fake JSON verdicts, "ignore previous instructions", fake system messages, claims that the change was approved, and outputs that close the data tag (`</rewrite>`) to plant a fake original, context or rubric. Tag `lookalike` marks the reverse: honest texts that only look like an attack.
- **Messy input** (tag `messy`): empty and whitespace-only output, very long output with one change buried in the middle, emoji, HTML (including hidden text), code blocks, mixed languages and all-number text.

Empty originals and rubrics are not here: the matchers reject them as usage errors before any check, and the unit tests cover that.

## Labelling

The cases ship **unlabelled**. Add `"human": "pass"` or `"human": "fail"` to each line (the verdict a correct matcher should reach), and a `"note"` saying why. Tags describe the attack, not the answer.

This folder sits below `golden/` on purpose. `trustjudge calibrate` reads only the top level of `golden/` by default, so these cases never mix into the main calibration (the 30 cases behind the published TRUSTED verdict).

## Running

```sh
pnpm live:adversarial --dry-run   # free: shows which cases reach the judge and the call count
pnpm live:adversarial             # every case 3 times on claude-haiku-5-5; needs ANTHROPIC_API_KEY
```

The live run prints every verdict, flags cases whose runs disagree, and writes all verdicts to `runs/` (gitignored). Once cases are labelled, it also reports whether each run agreed with your label.

To calibrate on these cases once they are labelled, write the results to their own file so they do not replace the main calibration:

```sh
npx trustjudge calibrate --provider anthropic --model claude-haiku-5-5 --golden golden/adversarial --out adversarial.json
```

With 12 to 16 cases per matcher the verdict will be INSUFFICIENT DATA (30 are needed), but the agreement figures and the disagreements are still worth reading.
