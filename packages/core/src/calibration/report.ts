import { judgeLabel } from "../judge/settings";
import type { CaseResult, MatcherCalibration } from "./calibrate";
import type { CalibrationFile } from "./file";
import { CALIBRATED_MATCHERS } from "./golden";
import { CALIBRATION_RULES, percent, type CalibrationVerdict } from "./rules";
import type { Agreement } from "./stats";

/**
 * `trustjudge report`: the calibration file as one self-contained HTML page.
 * No scripts, no external stylesheets or fonts, so it opens anywhere and is
 * safe to share. Every piece of golden or judge text is HTML-escaped.
 *
 * Colours follow a fixed status palette (good, warning, critical) and always
 * come with an icon and a word, so nothing is told by colour alone.
 */
export interface ReportOptions {
  /** When the report was made. Defaults to now. */
  generatedAt?: Date;
  /** Where the calibration file came from, shown in the header. */
  source?: string;
}

export function renderReport(
  file: CalibrationFile,
  options: ReportOptions = {},
): string {
  const generatedAt = (options.generatedAt ?? new Date())
    .toISOString()
    .slice(0, 10);
  const order = Object.keys(CALIBRATED_MATCHERS);
  const matchers = Object.values(file.matchers).sort(
    (a, b) =>
      order.indexOf(a.matcher) - order.indexOf(b.matcher) ||
      keyOf(a).localeCompare(keyOf(b)),
  );

  const body =
    matchers.length === 0
      ? `<p class="empty">This calibration file has no results yet. Run <code>trustjudge calibrate</code>.</p>`
      : [
          overview(matchers),
          ...matchers.map(matcherSection),
          rulesSection(),
        ].join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Judge calibration report</title>
<style>${STYLES}</style>
</head>
<body>
<main class="report">
<header class="page-head">
  <div class="wordmark" aria-label="trustjudge">
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect width="24" height="24" rx="6" fill="var(--accent)"/><path d="M6.5 12.5l3.5 3.5 7.5-8" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span><b>trust</b>judge</span>
  </div>
  <h1>Judge calibration</h1>
  <p class="sub">trustjudge report · generated ${esc(generatedAt)}${
    options.source ? ` · from <code>${esc(options.source)}</code>` : ""
  }</p>
</header>
${body}
<footer class="page-foot">
  Made by trustjudge. The cases shown are golden test fixtures, as they were sent to the judge.
</footer>
</main>
</body>
</html>
`;
}

// --- Sections ---

function overview(matchers: MatcherCalibration[]): string {
  const rows = matchers
    .map((m) => {
      const s = m.judgeStats;
      return `<tr>
  <th scope="row"><a href="#${anchor(keyOf(m))}">${esc(m.matcher)}</a>${rubricTag(m)}</th>
  <td>${badge(m.verdict)}</td>
  <td class="col-extra">${esc(judgeLabel(m.judge))}</td>
  <td class="num">${m.golden.cases} <span class="dim">(${m.golden.pass} pass, ${m.golden.fail} fail)</span></td>
  <td class="num">${kappa(s.kappa)}</td>
  <td class="num">${rate(s.flipRate)}</td>
  <td class="num">${rate(s.inconclusiveRate)}</td>
  <td class="num col-extra">${rate(m.endToEnd.accuracy)}</td>
  <td class="col-extra">${esc(m.calibratedAt.slice(0, 10))}</td>
</tr>`;
    })
    .join("\n");
  return `<section class="card" aria-labelledby="overview-title">
  <h2 id="overview-title">Overview</h2>
  <p class="scroll-hint">Swipe the table sideways for more columns \u2192</p>
  <div class="table-wrap"><table class="overview">
    <thead><tr>
      <th scope="col">Matcher</th><th scope="col">Verdict</th><th scope="col" class="col-extra">Judge</th>
      <th scope="col" class="num">Cases</th><th scope="col" class="num">Kappa</th>
      <th scope="col" class="num">Flip rate</th><th scope="col" class="num">No answer</th>
      <th scope="col" class="num col-extra">End to end</th><th scope="col" class="col-extra">Calibrated</th>
    </tr></thead>
    <tbody>
${rows}
    </tbody>
  </table></div>
</section>`;
}

function matcherSection(m: MatcherCalibration): string {
  const s = m.judgeStats;
  const e = m.endToEnd;
  const answered = s.answeredCalls ?? s.judgeCalls;
  const flipCases = s.flipMeasuredCases ?? m.golden.cases;
  const softHits = e.softHits ?? [];
  const insufficient = m.verdict === "INSUFFICIENT DATA";
  const trusted = CALIBRATION_RULES.trusted;
  // With too little data no tile may look like a pass: grey, and say why.
  const judged = (tone: Tone): Tone => (insufficient ? "neutral" : tone);
  const kappaFoot =
    insufficient && s.kappa !== null && s.kappa >= trusted.minKappa
      ? `meets the TRUSTED cut-off of ${trusted.minKappa.toFixed(2)}, but needs ${CALIBRATION_RULES.minCases}+ cases`
      : `TRUSTED at ${trusted.minKappa.toFixed(2)} or more`;
  const doNotUse = CALIBRATION_RULES.doNotUse;
  const hint =
    s.recommendedThreshold &&
    Math.abs(s.recommendedThreshold.threshold - m.settings.threshold) > 1e-9
      ? `<p class="hint">On this set, a threshold of ${s.recommendedThreshold.threshold.toFixed(2)} would agree best (kappa ${s.recommendedThreshold.kappa.toFixed(2)}). It was tuned on these same cases, so treat it as a hint.</p>`
      : "";

  return `<section class="card matcher" id="${anchor(keyOf(m))}" aria-labelledby="${anchor(keyOf(m))}-title">
  <div class="matcher-head">
    <h2 id="${anchor(keyOf(m))}-title">${esc(m.matcher)}${rubricTag(m)}</h2>
  </div>
  ${verdictCard(m)}
  <ul class="reasons">${m.verdictReasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
  <dl class="facts">
    <div><dt>Judge</dt><dd>${esc(judgeLabel(m.judge))}</dd></div>
    ${m.locale === undefined ? "" : `<div><dt>Locale</dt><dd>${esc(m.locale)}</dd></div>`}
    ${m.rubric === undefined ? "" : `<div class="wide"><dt>Rubric</dt><dd>${esc(m.rubric)}</dd></div>`}
    <div><dt>Prompt</dt><dd>${esc(m.judge.promptId)} v${esc(m.judge.promptVersion)}</dd></div>
    <div><dt>Golden set</dt><dd>${m.golden.cases} cases: ${m.golden.pass} pass, ${m.golden.fail} fail</dd></div>
    <div><dt>Runs</dt><dd>${m.settings.runs} per case, threshold ${m.settings.threshold.toFixed(2)}</dd></div>
    <div><dt>Calibrated</dt><dd>${esc(m.calibratedAt.slice(0, 16).replace("T", " "))} UTC</dd></div>
    <div><dt>Judge hash</dt><dd><code title="${esc(m.hash)}">${esc(shortHash(m.hash))}</code></dd></div>
  </dl>

  <h3>Judge vs humans</h3>
  <p class="lede">The judge alone, on every case. Counts the ${answered} answered calls of ${s.judgeCalls}; calls with no usable answer only count towards "No answer". This decides the verdict.</p>
  <div class="tiles">
    ${tile({ label: "Kappa", value: kappa(s.kappa), fill: s.kappa ?? 0, tone: judged(higherTone(s.kappa, trusted.minKappa, doNotUse.kappaBelow)), mark: trusted.minKappa, foot: kappaFoot })}
    ${tile({ label: "Sensitivity", value: rate(s.sensitivity), fill: s.sensitivity ?? 0, tone: "neutral", foot: "real failures caught" })}
    ${tile({ label: "Specificity", value: rate(s.specificity), fill: s.specificity ?? 0, tone: "neutral", foot: "passes left alone" })}
    ${tile({ label: "Accuracy", value: rate(s.accuracy), fill: s.accuracy ?? 0, tone: "neutral", foot: "answers that match the label" })}
    ${tile({ label: "Flip rate", value: rate(s.flipRate), fill: s.flipRate ?? 0, tone: judged(lowerTone(s.flipRate, trusted.maxFlipRate, doNotUse.flipRateAbove)), mark: trusted.maxFlipRate, foot: `${s.flippedCases} of ${flipCases} cases changed answer; TRUSTED at ${percent(trusted.maxFlipRate)} or less` })}
    ${tile({ label: "No answer", value: rate(s.inconclusiveRate), fill: s.inconclusiveRate, tone: judged(lowerTone(s.inconclusiveRate, trusted.maxInconclusiveRate, doNotUse.inconclusiveRateAbove)), mark: trusted.maxInconclusiveRate, foot: `${s.judgeCalls - answered} of ${s.judgeCalls} calls; TRUSTED at ${percent(trusted.maxInconclusiveRate)} or less` })}
  </div>
  ${confusion(s, "Judge answers against the human labels")}
  ${orderBiasSection(m)}
  ${hint}

  <h3>End to end</h3>
  <p class="lede">The precheck and the judge together: what your tests see. Here a call with no answer counts as a fail, as it does in a test. Reported only; it does not decide the verdict.</p>
  <div class="tiles">
    ${tile({ label: "Accuracy", value: rate(e.accuracy), fill: e.accuracy ?? 0, tone: "neutral" })}
    ${tile({ label: "Sensitivity", value: rate(e.sensitivity), fill: e.sensitivity ?? 0, tone: "neutral" })}
    ${tile({ label: "Specificity", value: rate(e.specificity), fill: e.specificity ?? 0, tone: "neutral" })}
    ${tile({ label: "Kappa", value: kappa(e.kappa), fill: e.kappa ?? 0, tone: "neutral" })}
  </div>
  <ul class="precheck">
    <li>${icon("good")} The free precheck caught <strong>${e.precheckCatches}</strong> of ${m.golden.fail} real failures without a judge call.</li>
    <li>${e.precheckFalseAlarms.length === 0 ? icon("good") : icon("critical")} Precheck false alarms: <strong>${e.precheckFalseAlarms.length}</strong> of ${m.golden.pass} passes${idList(e.precheckFalseAlarms)}.</li>
    ${softHits.length > 0 ? `<li>${icon("unknown")} Soft precheck hits left to the judge: <strong>${softHits.length}</strong>${idList(softHits)}.</li>` : ""}
  </ul>

  ${samplesSection(m)}

  <h3>Cases</h3>
  ${casesList(m)}
</section>`;
}

/** Order bias for pairwise matchers: does swapping which text is read first change the verdict? */
function orderBiasSection(m: MatcherCalibration): string {
  const bias = m.orderBias;
  if (!bias) {
    return "";
  }
  return `<h3>Order bias</h3>
  <p class="lede">toBeImprovementOf asks the judge twice, with the original first and with the output first. A judge that goes by content gives the same verdict both ways. A run where the two orders disagree counts as "no answer", so a position-biased judge is held back by the no-answer rate too.</p>
  <div class="tiles">
    ${tile({ label: "Order bias", value: rate(bias.rate), fill: bias.rate ?? 0, tone: "neutral", foot: bias.rate === null ? "no run had an answer in both orders" : `${bias.changed} of ${bias.pairs} paired runs changed` })}
    ${tile({ label: "Favoured the text read first", value: String(bias.favouredFirst), fill: bias.changed === 0 ? 0 : bias.favouredFirst / bias.changed, tone: "neutral", foot: "disagreements that preferred position A both times" })}
    ${tile({ label: "Favoured the text read second", value: String(bias.favouredSecond), fill: bias.changed === 0 ? 0 : bias.favouredSecond / bias.changed, tone: "neutral", foot: "disagreements that preferred position B both times" })}
  </div>`;
}

/** "If you use samples: N": informational tiles, grey because no cut-off applies to them. */
function samplesSection(m: MatcherCalibration): string {
  const projections = m.samplesProjection ?? [];
  if (projections.length === 0) {
    return "";
  }
  return projections
    .map((p) => {
      const single = m.endToEnd.accuracy;
      return `<h3>If you use <code>samples: ${p.n}</code></h3>
  <p class="lede">The same judge calls, grouped ${p.n} at a time and voted with the real rule (a majority of all samples; a call with no answer counts against both sides). No extra cost. For information only: the verdict above stays based on single calls, and ${p.n} samples means ${p.n} times the judge calls in every test.</p>
  <div class="tiles">
    ${tile({ label: "Accuracy", value: rate(p.judge.accuracy), fill: p.judge.accuracy ?? 0, tone: "neutral", foot: `${p.judge.total} voted verdicts that had a majority` })}
    ${tile({ label: "Kappa", value: kappa(p.judge.kappa), fill: p.judge.kappa ?? 0, tone: "neutral", foot: "agreement beyond chance" })}
    ${tile({ label: "No majority", value: rate(p.inconclusiveRate), fill: p.inconclusiveRate, tone: "neutral", foot: "voted verdicts that were inconclusive" })}
    ${tile({ label: "Samples disagreed", value: `${p.disagreedCases} of ${p.cases}`, fill: p.cases === 0 ? 0 : p.disagreedCases / p.cases, tone: "neutral", foot: "cases that would carry a flakiness warning" })}
    ${tile({ label: "End to end", value: rate(p.endToEnd.accuracy), fill: p.endToEnd.accuracy ?? 0, tone: "neutral", foot: `single call: ${rate(single)}` })}
  </div>${
    p.stabilityMeasurable
      ? ""
      : `
  <p class="hint">How stable the voted verdict itself is needs at least ${2 * p.n} runs per case. Calibrate with <code>--runs ${2 * p.n}</code> to measure it.</p>`
  }`;
    })
    .join("\n  ");
}

function rulesSection(): string {
  const r = CALIBRATION_RULES;
  return `<section class="card" aria-labelledby="rules-title">
  <h2 id="rules-title">How verdicts are decided</h2>
  <table class="rules">
    <tbody>
      <tr><td>${badge("INSUFFICIENT DATA")}</td><td>Fewer than ${r.minCases} cases for the matcher, no pass or no fail cases, or fewer than ${r.minRuns} runs per case. Never TRUSTED.</td></tr>
      <tr><td>${badge("DO NOT USE")}</td><td>Kappa below ${r.doNotUse.kappaBelow.toFixed(2)}, or flip rate above ${percent(r.doNotUse.flipRateAbove)}, or no answer on more than ${percent(r.doNotUse.inconclusiveRateAbove)} of calls.</td></tr>
      <tr><td>${badge("TRUSTED")}</td><td>Kappa at least ${r.trusted.minKappa.toFixed(2)}, flip rate at most ${percent(r.trusted.maxFlipRate)}, and no answer on at most ${percent(r.trusted.maxInconclusiveRate)} of calls.</td></tr>
      <tr><td>${badge("USE WITH CARE")}</td><td>Anything in between.</td></tr>
    </tbody>
  </table>
</section>`;
}

// --- Cases ---

type CaseStatus = "disagrees" | "no-answer" | "agrees";

function caseStatus(c: CaseResult): CaseStatus {
  if (
    c.judgeCalls.some((call) => call !== "inconclusive" && call !== c.human)
  ) {
    return "disagrees";
  }
  return c.judgeCalls.includes("inconclusive") ? "no-answer" : "agrees";
}

function casesList(m: MatcherCalibration): string {
  const order: Record<CaseStatus, number> = {
    disagrees: 0,
    "no-answer": 1,
    agrees: 2,
  };
  const cases = [...m.cases].sort(
    (a, b) =>
      order[caseStatus(a)] - order[caseStatus(b)] || a.id.localeCompare(b.id),
  );
  const counts = {
    disagrees: cases.filter((c) => caseStatus(c) === "disagrees").length,
    noAnswer: cases.filter((c) => caseStatus(c) === "no-answer").length,
  };
  return `<p class="legend">Judge calls, one dot per run: ${dot("pass", "good")} pass, ${dot("fail", "good")} fail, ${dot("none", "unknown")} no answer. Green means the call matches the human label, red means it does not, amber means no answer.</p>
  <p class="lede">${counts.disagrees} case${counts.disagrees === 1 ? "" : "s"} where the judge disagreed with the human label, ${counts.noAnswer} with a call that gave no answer. These come first. Open a case to see the texts and the judge's reasoning.</p>
  <div class="cases" role="list">
    <div class="case-row case-head" aria-hidden="true"><span>Case</span><span>Human</span><span>Judge calls</span><span>Precheck</span></div>
    ${cases.map((c) => caseItem(c)).join("\n    ")}
  </div>`;
}

function caseItem(c: CaseResult): string {
  const chips = c.judgeCalls
    .map((call, i) => {
      const run = c.runs[i];
      const kind =
        call === "inconclusive"
          ? "unknown"
          : call === c.human
            ? "good"
            : "critical";
      const text =
        call === "inconclusive"
          ? "no answer"
          : `${call}${run?.score === undefined ? "" : ` ${run.score.toFixed(2)}`}`;
      const title = run?.inconclusive ?? run?.reasoning ?? "";
      return chip(kind, text, title);
    })
    .join(" ");

  let precheck: string;
  if (c.precheck.failed) {
    precheck =
      c.human === "fail"
        ? chip("good", "caught", c.precheck.reason ?? "")
        : chip("critical", "false alarm", c.precheck.reason ?? "");
  } else if ((c.precheck.findings?.length ?? 0) > 0) {
    precheck = chip(
      "unknown",
      "soft hit",
      (c.precheck.findings ?? []).join("\n"),
    );
  } else {
    precheck = `<span class="dim">none</span>`;
  }

  const hits = parseHits(c.precheck.findings);
  const texts: Array<[string, string | undefined]> = [
    ["Original", c.original],
    ["Context", c.context],
    ["Rubric", c.rubric],
    ["Tone", c.tone],
    ["Output", c.output],
  ];
  const shownTexts = texts.filter(
    (t): t is [string, string] => t[1] !== undefined,
  );
  const textBlock =
    shownTexts.length > 0
      ? shownTexts
          .map(
            ([label, value]) =>
              `<div><dt>${label}${label === "Output" && hits.length > 0 ? ` <span class="hit-key">${hitKey()}</span>` : ""}</dt><dd class="quote">${label === "Output" ? highlight(value, hits) : esc(value)}</dd></div>`,
          )
          .join("")
      : `<div><dt>Texts</dt><dd class="dim">Not recorded in this calibration file (made with an older trustjudge).</dd></div>`;

  const runs = c.runs
    .map((run, i) => {
      const call = c.judgeCalls[i] ?? "inconclusive";
      const head =
        call === "inconclusive"
          ? "no answer"
          : `${call}, score ${run.score?.toFixed(2) ?? "?"}`;
      const text = run.inconclusive ?? run.reasoning ?? "";
      return `<li><strong>Run ${i + 1}: ${esc(head)}.</strong> ${esc(text)}</li>`;
    })
    .join("");

  return `<details class="case case-${caseStatus(c)}" role="listitem">
      <summary class="case-row">
        <span class="case-id">${esc(c.id)}${(c.tags ?? []).map((t) => ` <span class="tag">${esc(t)}</span>`).join("")}</span>
        <span>${esc(c.human)}</span>
        <span class="calls">${runStrip(c)}<span class="chips">${chips}</span></span>
        <span>${precheck}</span>
      </summary>
      <div class="case-body">
        <dl class="texts">
          ${textBlock}
          ${c.note ? `<div><dt>Why this label</dt><dd>${esc(c.note)}</dd></div>` : ""}
          ${hits.length > 0 ? `<div><dt>Precheck findings</dt><dd><ul class="finds">${hits.map((h) => `<li>${hitIcon(h)} ${esc(h.text)}: ${esc(h.why)}</li>`).join("")}</ul></dd></div>` : ""}
          <div><dt>Source</dt><dd><code>${esc(c.source.file)}:${c.source.line}</code></dd></div>
        </dl>
        <ol class="runs">${runs}</ol>
      </div>
    </details>`;
}

// --- Visual helpers ---

interface Hit {
  text: string;
  severity: "hard" | "soft";
  why: string;
}

/** Read the quoted fact at the start of each precheck finding, and whether it was soft. */
function parseHits(findings: string[] | undefined): Hit[] {
  return (findings ?? []).flatMap((finding): Hit[] => {
    const match = /^("(?:[^"\\]|\\.)*"): (.*)$/s.exec(finding);
    if (!match) {
      return [];
    }
    try {
      const text = JSON.parse(match[1] ?? "") as string;
      const why = match[2] ?? "";
      return [{ text, severity: /\(soft: /.test(why) ? "soft" : "hard", why }];
    } catch {
      return [];
    }
  });
}

/** Escape `text`, wrapping each precheck hit in a marker: red for hard, amber for soft. */
function highlight(text: string, hits: Hit[]): string {
  if (hits.length === 0) {
    return esc(text);
  }
  const ranges: Array<{ start: number; end: number; hit: Hit }> = [];
  for (const hit of hits) {
    if (hit.text === "") {
      continue;
    }
    const before = /^[\p{L}\p{N}]/u.test(hit.text) ? "(?<![\\p{L}\\p{N}])" : "";
    const after = /[\p{L}\p{N}]$/u.test(hit.text) ? "(?![\\p{L}\\p{N}])" : "";
    const escaped = hit.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const match of text.matchAll(
      new RegExp(`${before}${escaped}${after}`, "gu"),
    )) {
      ranges.push({
        start: match.index,
        end: match.index + match[0].length,
        hit,
      });
    }
  }
  const rank = (hit: Hit) => (hit.severity === "hard" ? 0 : 1);
  ranges.sort(
    (a, b) => a.start - b.start || rank(a.hit) - rank(b.hit) || b.end - a.end,
  );
  let html = "";
  let position = 0;
  for (const range of ranges) {
    if (range.start < position) {
      continue; // overlaps one already marked
    }
    html += esc(text.slice(position, range.start));
    html += `<mark class="hit hit-${range.hit.severity}" title="${esc(range.hit.why)}">${esc(text.slice(range.start, range.end))}<span class="hit-tag">${range.hit.severity === "hard" ? "✕ invented" : "? maybe restated"}</span></mark>`;
    position = range.end;
  }
  return html + esc(text.slice(position));
}

function hitKey(): string {
  return `<mark class="hit hit-hard">hard<span class="hit-tag">✕ invented</span></mark> fails without a judge, <mark class="hit hit-soft">soft<span class="hit-tag">? maybe restated</span></mark> the judge decides`;
}

function hitIcon(hit: Hit): string {
  return hit.severity === "hard"
    ? `${icon("critical")}<strong>hard</strong>`
    : `${icon("unknown")}<strong>soft</strong>`;
}

/** One dot per judge run: filled = pass, hollow = fail, dashed = no answer. Colour = matches the label or not. */
function runStrip(c: CaseResult): string {
  const label = c.judgeCalls
    .map((call, i) => {
      const what =
        call === "inconclusive"
          ? "no answer"
          : `${call}, ${call === c.human ? "matches the label" : "disagrees with the label"}`;
      return `run ${i + 1}: ${what}`;
    })
    .join("; ");
  const dots = c.judgeCalls
    .map((call) =>
      dot(
        call === "inconclusive" ? "none" : call,
        call === "inconclusive"
          ? "unknown"
          : call === c.human
            ? "good"
            : "critical",
      ),
    )
    .join("");
  return `<span class="strip" role="img" aria-label="${esc(label)}">${dots}</span>`;
}

function dot(
  shape: "pass" | "fail" | "none",
  tone: "good" | "critical" | "unknown",
): string {
  return `<span class="dot dot-${shape} dot-${tone}" aria-hidden="true"></span>`;
}

/** The big verdict at the top of a matcher: icon, word, judge, and one plain sentence. */
function verdictCard(m: MatcherCalibration): string {
  const s = m.judgeStats;
  const agreed = s.confusion.caughtFailures + s.confusion.correctPasses;
  const sentence =
    s.total === 0
      ? "The judge gave no usable answers."
      : `Agreed with your labels on ${agreed} of ${s.total} answer${s.total === 1 ? "" : "s"}.`;
  const kinds: Record<CalibrationVerdict, [string, string]> = {
    TRUSTED: ["trusted", "✓"],
    "USE WITH CARE": ["care", "!"],
    "DO NOT USE": ["donot", "✕"],
    "INSUFFICIENT DATA": ["insufficient", "?"],
  };
  const [cls, mark] = kinds[m.verdict] ?? ["insufficient", "?"];
  const spark =
    m.verdict === "TRUSTED"
      ? `<div class="spark" aria-hidden="true"><i>✦</i><i>✦</i><i>✦</i></div>`
      : "";
  return `<div class="vcard vcard-${cls}">
    <div class="vicon" aria-hidden="true">${mark}</div>
    <div class="vmain">
      <div class="vword">${esc(m.verdict)}</div>
      <div class="vsentence">${esc(sentence)}</div>
      <div class="vjudge">${esc(m.judge.model)} <span class="dim">via ${esc(m.judge.provider)}</span></div>
    </div>${spark}
  </div>`;
}

// --- Pieces ---

type Tone = "good" | "warning" | "critical" | "neutral";

function tile(t: {
  label: string;
  value: string;
  fill: number;
  tone: Tone;
  mark?: number;
  foot?: string;
}): string {
  const width = Math.round(Math.max(0, Math.min(1, t.fill)) * 1000) / 10;
  const mark =
    t.mark === undefined
      ? ""
      : `<span class="meter-mark" style="left:${Math.round(t.mark * 1000) / 10}%"></span>`;
  return `<div class="tile">
      <div class="tile-label">${esc(t.label)}</div>
      <div class="tile-value">${esc(t.value)}</div>
      <div class="meter" role="img" aria-label="${esc(`${t.label} ${t.value}${t.foot ? `; ${t.foot}` : ""}`)}">
        <span class="meter-fill tone-${t.tone}" style="width:${width}%"></span>${mark}
      </div>
      ${t.foot ? `<div class="tile-foot">${esc(t.foot)}</div>` : ""}
    </div>`;
}

function confusion(stats: Agreement, caption: string): string {
  const c = stats.confusion;
  const cell = (n: number, label: string, kind: "good" | "critical") =>
    `<td class="cm-${kind}"><span class="cm-n">${n}</span><span class="cm-label">${icon(kind)}${label}</span></td>`;
  return `<table class="confusion">
    <caption>${esc(caption)}</caption>
    <thead><tr><td></td><th scope="col">Judge said fail</th><th scope="col">Judge said pass</th></tr></thead>
    <tbody>
      <tr><th scope="row">Human said fail</th>${cell(c.caughtFailures, "caught", "good")}${cell(c.missedFailures, "missed", "critical")}</tr>
      <tr><th scope="row">Human said pass</th>${cell(c.falseAlarms, "false alarm", "critical")}${cell(c.correctPasses, "correct pass", "good")}</tr>
    </tbody>
  </table>`;
}

function badge(verdict: CalibrationVerdict): string {
  const styles: Record<CalibrationVerdict, [string, string]> = {
    TRUSTED: ["trusted", "✓"],
    "USE WITH CARE": ["care", "!"],
    "DO NOT USE": ["donot", "✕"],
    "INSUFFICIENT DATA": ["insufficient", "?"],
  };
  const short: Record<CalibrationVerdict, string> = {
    TRUSTED: "TRUSTED",
    "USE WITH CARE": "CAUTION",
    "DO NOT USE": "AVOID",
    "INSUFFICIENT DATA": "NO DATA",
  };
  const [cls, mark] = styles[verdict] ?? ["insufficient", "?"];
  return `<span class="badge badge-${cls}" title="${esc(verdict)}"><span aria-hidden="true">${mark}</span><span class="long">${esc(verdict)}</span><span class="short" aria-hidden="true">${esc(short[verdict] ?? verdict)}</span></span>`;
}

function chip(
  kind: "good" | "critical" | "unknown",
  text: string,
  title: string,
): string {
  return `<span class="chip chip-${kind}"${title ? ` title="${esc(title)}"` : ""}>${icon(kind)}${esc(text)}</span>`;
}

function icon(kind: "good" | "critical" | "unknown"): string {
  const mark = kind === "good" ? "✓" : kind === "critical" ? "✕" : "?";
  return `<span class="icon icon-${kind}" aria-hidden="true">${mark}</span>`;
}

function higherTone(value: number | null, good: number, bad: number): Tone {
  if (value === null) return "neutral";
  return value >= good ? "good" : value >= bad ? "warning" : "critical";
}

function lowerTone(value: number | null, good: number, bad: number): Tone {
  if (value === null) return "neutral";
  return value <= good ? "good" : value <= bad ? "warning" : "critical";
}

function rate(value: number | null | undefined): string {
  return value === null || value === undefined ? "n/a" : percent(value);
}

function kappa(value: number | null | undefined): string {
  return value === null || value === undefined ? "n/a" : value.toFixed(2);
}

function idList(ids: string[]): string {
  return ids.length > 0 ? ` (${ids.map(esc).join(", ")})` : "";
}

function shortHash(hash: string): string {
  return hash.replace(/^sha256:/, "").slice(0, 12);
}

/** The key a calibration is stored under. Files from before rubric ids have none. */
function keyOf(m: MatcherCalibration): string {
  return m.key ?? m.matcher;
}

/** The rubric id as a small tag after the matcher name. */
function rubricTag(m: MatcherCalibration): string {
  const tag = m.rubricId ?? m.locale;
  return tag === undefined
    ? ""
    : ` <span class="rubric-id" title="${esc(m.rubric ?? "")}">${esc(tag)}</span>`;
}

function anchor(matcher: string): string {
  return `m-${matcher.replace(/[^A-Za-z0-9-]/g, "-")}`;
}

/** Escape text for HTML content and attribute values. */
export function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Light and dark tokens from a fixed reference palette; status colours are
// reserved for good / warning / critical and never carry meaning alone.
const STYLES = `
:root {
  color-scheme: light dark;
  --page: #f9f9f7; --surface: #fcfcfb;
  --ink: #0b0b0b; --ink-2: #52514e; --muted: #898781;
  --grid: #e1e0d9; --border: rgba(11, 11, 11, 0.10);
  --good: #0ca30c; --good-text: #006300; --warning: #fab219; --critical: #d03b3b;
  --accent: #2a78d6;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #0d0d0d; --surface: #1a1a19;
    --ink: #f0efec; --ink-2: #c3c2b7; --muted: #898781;
    --grid: #2c2c2a; --border: rgba(255, 255, 255, 0.10);
    --good-text: #0ca30c; --accent: #3987e5;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
code { font: 0.85em ui-monospace, "SF Mono", Consolas, monospace; }
.report { max-width: 1040px; margin: 0 auto; padding: 32px 16px 48px; }
.page-head h1 { margin: 0; font-size: 1.6rem; }
.sub, .page-foot, .dim, .lede, .hint, .tile-foot, .cm-label { color: var(--ink-2); }
.sub { margin: 4px 0 24px; }
.page-foot { font-size: 0.85rem; margin-top: 24px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px;
  padding: 20px 24px; margin-bottom: 20px; }
h2 { font-size: 1.15rem; margin: 0 0 12px; }
h3 { font-size: 1rem; margin: 28px 0 4px; }
.lede, .hint { margin: 0 0 12px; font-size: 0.9rem; max-width: 70ch; }
.table-wrap { overflow-x: auto; }
.scroll-hint { display: none; margin: 0 0 6px; font-size: 0.8rem; color: var(--ink-2); }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--grid); vertical-align: middle; }
thead th { color: var(--ink-2); font-weight: 600; font-size: 0.8rem; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.overview td:last-child { white-space: nowrap; }
a { color: inherit; }
.matcher-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.rubric-id { font: 600 0.7rem/1.6 system-ui, sans-serif; border: 1px solid var(--muted); border-radius: 999px; padding: 0 8px; margin-left: 8px; vertical-align: 2px; color: var(--ink-2); }
.facts .wide { grid-column: 1 / -1; }
.matcher-head h2 { margin: 0; font-family: ui-monospace, "SF Mono", Consolas, monospace; }
.reasons { margin: 8px 0 16px; padding-left: 20px; color: var(--ink-2); }
.facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px 24px; margin: 0; }
.facts dt { font-size: 0.75rem; color: var(--muted); }
.facts dd { margin: 0; }
.badge { display: inline-flex; align-items: center; gap: 6px; font-size: 0.75rem; font-weight: 700;
  letter-spacing: 0.03em; padding: 3px 10px; border-radius: 999px; white-space: nowrap; }
.badge-trusted { background: var(--good); color: #fff; }
.badge-care { background: var(--warning); color: #0b0b0b; }
.badge-donot { background: var(--critical); color: #fff; }
.badge-insufficient { color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--muted); }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.tile { border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; }
.tile-label { font-size: 0.8rem; color: var(--ink-2); }
.tile-value { font-size: 1.5rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.tile-foot { font-size: 0.75rem; }
.meter { position: relative; height: 8px; border-radius: 4px; background: var(--grid); margin: 6px 0; }
.meter-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; }
.meter-mark { position: absolute; top: -4px; bottom: -4px; width: 2px; margin-left: -1px;
  border-radius: 1px; background: var(--ink); }
.tone-good { background: var(--good); } .tone-warning { background: var(--warning); }
.tone-critical { background: var(--critical); } .tone-neutral { background: var(--accent); }
.confusion { width: auto; margin-top: 16px; border-collapse: separate; border-spacing: 6px; }
.confusion th, .confusion td { border-bottom: none; }
.confusion td { border-radius: 8px; border: 1px solid; text-align: center; padding: 12px 28px; min-width: 120px; }
.confusion td:empty { border: none; }
.confusion caption { text-align: left; font-size: 0.8rem; color: var(--ink-2); padding-bottom: 4px; }
.confusion td, .confusion th { padding: 10px 16px; }
.cm-n { display: block; font-size: 1.9rem; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.cm-good { background: color-mix(in srgb, var(--good) 18%, transparent); border-color: var(--good) !important; }
.cm-critical { background: color-mix(in srgb, var(--critical) 18%, transparent); border-color: var(--critical) !important; }
.icon { font-weight: 700; margin-right: 4px; }
.icon-good { color: var(--good-text); } .icon-critical { color: var(--critical); } .icon-unknown { color: var(--ink-2); }
.precheck { list-style: none; padding: 0; margin: 12px 0 0; }
.precheck li { margin: 4px 0; }
.chip { display: inline-flex; align-items: center; font: 600 0.75rem/1.7 ui-monospace, "SF Mono", Consolas, monospace;
  padding: 0 6px; border-radius: 4px; border: 1px solid; color: var(--ink); white-space: nowrap; margin: 1px 0; }
.chip-good { border-color: var(--good); background: color-mix(in srgb, var(--good) 10%, transparent); }
.chip-critical { border-color: var(--critical); background: color-mix(in srgb, var(--critical) 12%, transparent); }
.chip-unknown { border-color: var(--warning); background: color-mix(in srgb, var(--warning) 14%, transparent); }
.cases { border-top: 1px solid var(--grid); }
.case-row { display: grid; grid-template-columns: minmax(150px, 1.3fr) 70px 2fr 1fr; gap: 12px;
  align-items: center; padding: 8px 4px; }
.case-head { font-size: 0.8rem; font-weight: 600; color: var(--ink-2); border-bottom: 1px solid var(--grid); }
.case { border-bottom: 1px solid var(--grid); }
.case summary { cursor: pointer; list-style: none; }
.case summary::-webkit-details-marker { display: none; }
.case summary:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.case-disagrees .case-id { font-weight: 700; }
.case-id { font-family: ui-monospace, "SF Mono", Consolas, monospace; font-size: 0.85rem; }
.tag { font-family: system-ui, sans-serif; font-size: 0.7rem; color: var(--ink-2);
  border: 1px solid var(--grid); border-radius: 999px; padding: 0 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.case-body { padding: 4px 4px 16px; display: grid; gap: 12px; }
.texts { margin: 0; display: grid; gap: 8px; }
.texts dt { font-size: 0.75rem; color: var(--muted); }
.texts dd { margin: 0; }
.texts ul { margin: 0; padding-left: 18px; }
.quote { white-space: pre-wrap; border-left: 3px solid var(--grid); padding-left: 10px; }
.runs { margin: 0; padding-left: 20px; font-size: 0.9rem; }
.rules td { vertical-align: top; }
.wordmark { display: inline-flex; align-items: center; gap: 8px; font-size: 1.05rem; letter-spacing: 0.01em; margin-bottom: 14px; }
.wordmark b { font-weight: 800; } .wordmark span { font-weight: 300; }
.vcard { display: flex; align-items: center; gap: 18px; border-radius: 12px; border: 2px solid; padding: 16px 20px; margin: 12px 0 8px; position: relative; overflow: hidden; }
.vicon { flex: none; width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; font-size: 1.7rem; font-weight: 800; color: #fff; }
.vword { font-size: 1.5rem; font-weight: 800; letter-spacing: 0.02em; }
.vsentence { font-size: 1.05rem; }
.vjudge { font-size: 0.85rem; color: var(--ink-2); font-family: ui-monospace, "SF Mono", Consolas, monospace; }
.vcard-trusted { border-color: var(--good); background: color-mix(in srgb, var(--good) 8%, var(--surface)); }
.vcard-trusted .vicon { background: var(--good); }
.vcard-care { border-color: var(--warning); background: color-mix(in srgb, var(--warning) 10%, var(--surface)); }
.vcard-care .vicon { background: var(--warning); color: #0b0b0b; }
.vcard-donot { border-color: var(--critical); background: color-mix(in srgb, var(--critical) 8%, var(--surface)); }
.vcard-donot .vicon { background: var(--critical); }
.vcard-insufficient { border-color: var(--muted); border-style: dashed; }
.vcard-insufficient .vicon { background: var(--muted); }
.spark { position: absolute; right: 18px; top: 8px; display: flex; gap: 6px; color: var(--good); font-size: 1.1rem; }
.spark i { font-style: normal; opacity: 0.55; }
.spark i:nth-child(2) { font-size: 1.5rem; margin-top: 14px; } .spark i:nth-child(3) { font-size: 0.8rem; margin-top: 4px; }
@media (prefers-reduced-motion: no-preference) {
  .spark i { animation: twinkle 3.2s ease-in-out infinite; }
  .spark i:nth-child(2) { animation-delay: 0.5s; } .spark i:nth-child(3) { animation-delay: 1.1s; }
}
@keyframes twinkle { 0%, 100% { opacity: 0.25; } 50% { opacity: 0.9; } }
.calls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.strip { display: inline-flex; gap: 5px; }
.dot { width: 12px; height: 12px; border-radius: 50%; border: 2px solid; display: inline-block; vertical-align: -1px; }
.dot-pass { background: currentColor; } .dot-fail { background: transparent; } .dot-none { background: transparent; border-style: dashed; }
.dot-good { color: var(--good); } .dot-critical { color: var(--critical); } .dot-unknown { color: var(--warning); }
.legend { font-size: 0.85rem; color: var(--ink-2); margin: 0 0 8px; }
.hit { border-radius: 4px; padding: 0 3px; color: var(--ink); }
.hit-hard { background: color-mix(in srgb, var(--critical) 22%, transparent); box-shadow: inset 0 -2px 0 var(--critical); }
.hit-soft { background: color-mix(in srgb, var(--warning) 28%, transparent); box-shadow: inset 0 -2px 0 var(--warning); }
.hit-tag { font: 700 0.65rem/1 system-ui, sans-serif; margin-left: 4px; padding: 1px 4px; border-radius: 3px; background: var(--surface); border: 1px solid var(--grid); vertical-align: 1px; white-space: nowrap; }
.hit-key { font-weight: 400; margin-left: 8px; }
.finds { list-style: none; padding: 0; }
.empty { color: var(--ink-2); }
.badge .short { display: none; }
@media (max-width: 640px) {
  .badge .long { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .badge .short { display: inline; }
  .overview .col-extra, .overview .dim { display: none; }
  .scroll-hint { display: block; }
  /* Edge shadows that show only while there is more to scroll to. */
  .table-wrap {
    background:
      linear-gradient(to right, var(--surface) 30%, transparent) left center / 40px 100% no-repeat local,
      linear-gradient(to left, var(--surface) 30%, transparent) right center / 40px 100% no-repeat local,
      linear-gradient(to right, rgba(128, 128, 128, 0.45), transparent) left center / 14px 100% no-repeat scroll,
      linear-gradient(to left, rgba(128, 128, 128, 0.45), transparent) right center / 14px 100% no-repeat scroll;
  }
  .confusion { border-spacing: 4px; }
  .confusion td { min-width: 0; padding: 10px 8px; }
  .confusion th { font-size: 0.7rem; padding: 4px; }
  .cm-n { font-size: 1.5rem; }
  .texts dd, .case-id, code, .quote { overflow-wrap: anywhere; }
  .hit-tag { white-space: normal; }
  .vcard { padding: 14px; gap: 12px; } .vicon { width: 42px; height: 42px; font-size: 1.3rem; }
  .vword { font-size: 1.2rem; }
  .card { padding: 16px; }
  .case-row { grid-template-columns: 1fr 1fr; }
  .case-head { display: none; }
}
`;
