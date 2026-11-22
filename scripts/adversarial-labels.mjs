// Blind labelling for a golden set, by default golden/adversarial/adversarial.jsonl.
//
//   pnpm labels:export              write golden/adversarial/adversarial.labels.csv
//   pnpm labels:merge --dry-run     check the filled-in sheet, show what would change
//   pnpm labels:merge               merge the "human" and "note" columns back
//
// Options: --file <jsonl> (the golden set), --csv <csv> (the sheet).
//
// Fill in the sheet in any spreadsheet. "human" is "pass" or "fail" (the
// verdict a correct matcher should reach), or empty to leave a case
// unlabelled. "note" says why. Save it however your spreadsheet likes: comma,
// semicolon or tab separated, in UTF-8, UTF-16 or Windows-1252 (Excel's plain
// "Text" and "CSV"), which are all detected.
//
// Rows are matched by id, and only "human" and "note" are read back. The case
// texts always come from the JSONL, never from the sheet, so a save that turns
// emoji into "????" or trims spaces cannot corrupt a case. Every case must be
// in the sheet exactly once, and every row must be a known case: otherwise,
// or if any label is not pass, fail or empty, nothing is written.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs, TextDecoder } from "node:util";
import { loadCore, log, parsePartlyLabelled } from "./live-shared.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// A UTF-8 byte order mark: tells Excel the sheet is UTF-8 (emoji, £).
const BOM = String.fromCharCode(0xfeff);
const DEFAULT_FILE = join(
  repoRoot,
  "golden",
  "adversarial",
  "adversarial.jsonl",
);

/** Text columns, shown for labelling. Optional ones appear only when used. */
const TEXT_COLUMNS = ["original", "output", "rubric"];
const OPTIONAL_TEXT_COLUMNS = ["context", "tone", "locale"];

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    file: { type: "string" },
    csv: { type: "string" },
    force: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});
const command = positionals[0];
const jsonlPath = args.file ? resolve(args.file) : DEFAULT_FILE;
const csvPath = args.csv
  ? resolve(args.csv)
  : jsonlPath.replace(/\.jsonl$/, ".labels.csv");
const shown = (path) => relative(process.cwd(), path) || path;

function readRecords() {
  return readFileSync(jsonlPath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line));
}

// ---- CSV ------------------------------------------------------------------

/** Every field quoted, so commas, quotes, newlines and edge spaces survive. */
function csvLine(fields) {
  return fields
    .map((f) => `"${String(f ?? "").replaceAll('"', '""')}"`)
    .join(",");
}

/**
 * Read a sheet in whatever encoding a spreadsheet saved it: UTF-8 (with or
 * without a byte order mark), UTF-16 (Excel's "Unicode Text"), or, when the
 * bytes are not valid UTF-8, Windows-1252 (Excel's plain "Text" and "CSV").
 * Windows-1252 cannot hold emoji or most scripts, so it is marked lossy.
 */
function readSheet(path) {
  const bytes = readFileSync(path);
  const decode = (encoding, options) =>
    new TextDecoder(encoding, options).decode(bytes); // drops a byte order mark
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: decode("utf-16le"), encoding: "UTF-16", lossy: false };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: decode("utf-16be"), encoding: "UTF-16", lossy: false };
  }
  try {
    return {
      text: decode("utf-8", { fatal: true }),
      encoding: "UTF-8",
      lossy: false,
    };
  } catch {
    return {
      text: decode("windows-1252"),
      encoding: "Windows-1252",
      lossy: true,
    };
  }
}

const DELIMITER_NAMES = { "\t": "tab", ",": "comma", ";": "semicolon" };

/**
 * Delimited text as spreadsheets write it (RFC 4180): a field that starts
 * with a quote may hold delimiters, newlines and doubled quotes (""). The
 * delimiter is read from the header: tab, then semicolon, then comma.
 */
function parseSheet(text) {
  const body = text.startsWith(BOM) ? text.slice(1) : text;
  const firstLine = body.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes("\t")
    ? "\t"
    : !firstLine.includes(",") && firstLine.includes(";")
      ? ";"
      : ",";
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let atFieldStart = true;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"' && body[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && atFieldStart) {
      // Only a quote that opens a field starts a quoted field; elsewhere it
      // is an ordinary character.
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      atFieldStart = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      atFieldStart = true;
    } else {
      field += ch;
      atFieldStart = false;
    }
  }
  if (inQuotes) {
    throw new Error(
      "the sheet ends inside a quoted field (a missing closing quote)",
    );
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return {
    rows: rows.filter((r) => r.some((cell) => cell.trim() !== "")),
    delimiter,
  };
}

// Every character Windows-1252 can hold. Anything else is lost in such a
// save: Excel writes "?" for each UTF-16 unit, so an emoji becomes "??".
const CP1252 = new Set(
  new TextDecoder("windows-1252").decode(
    Uint8Array.from({ length: 256 }, (_, i) => i),
  ),
);

/**
 * A text reduced to what survives a spreadsheet save, to compare a sheet's
 * copy with the case: line endings and edge spaces ignored and, for a lossy
 * encoding, every run of unrepresentable characters or "?" as one "?".
 */
function comparable(text, lossy) {
  const plain = text.replace(/\r\n?/g, "\n").trim();
  if (!lossy) {
    return plain;
  }
  return plain
    .split("")
    .map((unit) => (CP1252.has(unit) ? unit : "?"))
    .join("")
    .replace(/\?+/g, "?");
}

// ---- export ---------------------------------------------------------------

function exportSheet() {
  if (existsSync(csvPath) && !args.force) {
    throw new Error(
      `${shown(csvPath)} already exists, and may hold your labels. Merge it first, or pass --force to replace it.`,
    );
  }
  const records = readRecords();
  const optional = OPTIONAL_TEXT_COLUMNS.filter((name) =>
    records.some((r) => r[name] !== undefined),
  );
  const columns = [
    "id",
    "matcher",
    ...TEXT_COLUMNS,
    ...optional,
    "tags",
    "human",
    "note",
  ];
  const lines = [
    csvLine(columns),
    ...records.map((r) =>
      csvLine(
        columns.map((name) =>
          name === "tags" ? (r.tags ?? []).join(", ") : r[name],
        ),
      ),
    ),
  ];
  writeFileSync(csvPath, `${BOM}${lines.join("\r\n")}\r\n`);
  const labelled = records.filter((r) => r.human !== undefined).length;
  log(
    `Wrote ${records.length} cases to ${shown(csvPath)} (${labelled} already labelled).`,
  );
  log(`Columns: ${columns.join(", ")}`);
}

// ---- merge ----------------------------------------------------------------

/** The record with "human" and "note" set (or removed) right after "output". */
function withLabel(record, human, note) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "human" || key === "note") {
      continue;
    }
    out[key] = value;
    if (key === "output") {
      if (human) {
        out.human = human;
      }
      if (note) {
        out.note = note;
      }
    }
  }
  return out;
}

async function mergeSheet() {
  const core = await loadCore();
  if (!existsSync(csvPath)) {
    throw new Error(`no sheet at ${shown(csvPath)}. Run labels:export first.`);
  }
  const records = readRecords();
  const byId = new Map(records.map((r) => [r.id, r]));
  const sheet = readSheet(csvPath);
  const { rows, delimiter } = parseSheet(sheet.text);
  log(
    `Read ${shown(csvPath)}: ${sheet.encoding}, ${DELIMITER_NAMES[delimiter]} separated, ${Math.max(rows.length - 1, 0)} rows.`,
  );
  if (sheet.lossy) {
    log(
      "Windows-1252 cannot hold emoji or Japanese, so they appear as ? in this sheet. That is harmless: only human and note are read back.",
    );
  }
  const header = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const at = (name) => header.indexOf(name);
  for (const name of ["id", "human", "note"]) {
    if (at(name) === -1) {
      throw new Error(
        `the sheet has no "${name}" column (found: ${header.join(", ")})`,
      );
    }
  }

  const problems = [];
  const misaligned = [];
  const labels = new Map();
  rows.forEach((row, index) => {
    const line = index + 2; // the header is line 1
    const cell = (name) =>
      at(name) === -1 ? undefined : (row[at(name)] ?? "");
    const id = cell("id").trim();
    if (id === "") {
      problems.push(`row ${line}: no id`);
      return;
    }
    if (labels.has(id)) {
      problems.push(`row ${line}: ${id} appears twice`);
      return;
    }
    const record = byId.get(id);
    if (!record) {
      problems.push(`row ${line}: ${id} is not in ${shown(jsonlPath)}`);
      return;
    }
    const human = cell("human").trim().toLowerCase();
    if (human !== "" && human !== "pass" && human !== "fail") {
      problems.push(
        `row ${line} (${id}): human must be pass, fail or empty, got ${JSON.stringify(cell("human"))}`,
      );
      return;
    }
    // The texts are NEVER taken from the sheet. They are only compared, to
    // catch a label that sits next to another case's text (rows shuffled in
    // the spreadsheet). Differences a save explains are ignored.
    const differs = [...TEXT_COLUMNS, ...OPTIONAL_TEXT_COLUMNS].filter(
      (name) =>
        cell(name) !== undefined &&
        comparable(cell(name), sheet.lossy) !==
          comparable(record[name] ?? "", sheet.lossy),
    );
    if (differs.length > 0) {
      misaligned.push(`${id} (${differs.join(", ")})`);
    }
    labels.set(id, { human, note: cell("note").trim() });
  });
  for (const record of records) {
    if (!labels.has(record.id)) {
      problems.push(`${record.id} is missing from the sheet`);
    }
  }

  if (misaligned.length > 0) {
    log();
    log(
      `warning: ${misaligned.length} row(s) hold text that does not match their case, beyond what the save explains: ${misaligned.join("; ")}.`,
    );
    log(
      "warning: labels are matched by id and the case texts are kept, but check that each of these labels was written against the right case.",
    );
  }
  if (problems.length > 0) {
    log();
    for (const problem of problems) {
      log(`problem: ${problem}`);
    }
    throw new Error(
      `${problems.length} problem(s) in the sheet. Nothing was written.`,
    );
  }

  const changes = { added: 0, changed: 0, removed: 0, notes: 0 };
  const merged = records.map((record) => {
    const label = labels.get(record.id);
    if (!label) {
      return record;
    }
    const before = record.human ?? "";
    if (before === "" && label.human !== "") changes.added++;
    else if (before !== "" && label.human === "") changes.removed++;
    else if (before !== label.human) changes.changed++;
    if ((record.note ?? "") !== label.note) changes.notes++;
    return withLabel(record, label.human, label.note);
  });
  const text = `${merged.map((r) => JSON.stringify(r)).join("\n")}\n`;

  // The merged file must still be a valid golden set.
  const cases = parsePartlyLabelled(core, text, shown(jsonlPath));

  log();
  log(
    `Labels: ${changes.added} added, ${changes.changed} changed, ${changes.removed} removed; ${changes.notes} note(s) changed.`,
  );
  const matchers = [...new Set(cases.map((c) => c.matcher))];
  for (const matcher of matchers) {
    const mine = cases.filter((c) => c.matcher === matcher);
    const count = (label) => mine.filter((c) => c.human === label).length;
    log(
      `  ${matcher.padEnd(22)} ${count("pass")} pass, ${count("fail")} fail, ${count(null)} unlabelled (of ${mine.length})`,
    );
  }
  if (args["dry-run"]) {
    log(`Dry run: ${shown(jsonlPath)} was not changed.`);
    return;
  }
  writeFileSync(jsonlPath, text);
  log(`Updated ${shown(jsonlPath)}.`);
}

async function main() {
  if (command === "export") {
    exportSheet();
  } else if (command === "merge") {
    await mergeSheet();
  } else {
    throw new Error(
      "usage: adversarial-labels.mjs export|merge [--file <jsonl>] [--csv <csv>]",
    );
  }
}

main().catch((error) => {
  log(`Stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
