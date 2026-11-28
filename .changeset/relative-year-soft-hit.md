---
"@trustjudge/core": patch
---

`toNotInventFactsFrom`: a year counted from "last year" or "next year" is now a soft precheck hit when the original or `context` gives the year to count from. "We launched last year." rewritten as "We launched in 2025." with `context: "This text was written in November 2026."` used to fail at the precheck; now the judge decides, and it sees the context. Without a year to count from, it still fails at the precheck.
