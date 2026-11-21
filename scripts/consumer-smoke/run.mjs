// Consumer smoke test for the published packages.
//
// Installs the packed @trustjudge tarballs into a fresh project outside the
// repo, the way a user would get them from npm, and checks that a consumer can:
//   - import them from plain Node, as ESM and as CommonJS
//   - type-check against them (several TypeScript versions and module settings)
//   - run the `trustjudge` CLI
//   - use the matchers inside real Playwright and Vitest runs
//
// Usage (from the repo root):
//   node scripts/consumer-smoke/run.mjs                   build, pack, then test
//   node scripts/consumer-smoke/run.mjs --tarballs <dir>  test tarballs packed earlier
//   node scripts/consumer-smoke/run.mjs --keep            keep the throwaway project
//
// CI packs once on Node 22 and runs this with --tarballs on every supported
// Node version, so this file must only use Node built-ins available in Node 22.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");
const isWindows = process.platform === "win32";

const PACKAGES = ["core", "playwright", "vitest"];

/** Files every tarball must contain, relative to the package root. */
const REQUIRED_FILES = [
  "package.json",
  "LICENSE",
  "README.md",
  "dist/index.js",
  "dist/index.cjs",
  "dist/index.d.ts",
  "dist/index.d.cts",
];
const REQUIRED_FILES_EXTRA = { core: ["dist/cli.js"] };

/** Paths that must never be published. */
const FORBIDDEN_PATHS =
  /^(src|tests|node_modules|test-results)\/|tsconfig|\.tsbuildinfo$|^dist\/cli\.cjs/;

/** TypeScript installs in the project (npm aliases, see project/package.json). */
const TYPESCRIPTS = ["typescript-5", "typescript-6", "typescript-latest"];
const TSCONFIGS = ["tsconfig.json", "tsconfig.bundler.json"];

const { values: args } = parseArgs({
  options: {
    tarballs: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});

/** @type {{ name: string, status: "PASS" | "FAIL" | "SKIP", note?: string }[]} */
const results = [];

function log(message = "") {
  process.stdout.write(`${message}\n`);
}

function heading(title) {
  log();
  log(`=== ${title}`);
}

/**
 * Run a command and stream its output. Returns true on exit code 0.
 *
 * On Windows, npm, pnpm and the bin launchers npm creates are .cmd files,
 * which Node can only start through a shell. For those we build one quoted
 * command line. Everything else (mostly `node <script>`) runs with no shell.
 */
function run(command, commandArgs, options = {}) {
  const needsShell =
    isWindows &&
    (command === "npm" || command === "pnpm" || command.endsWith(".cmd"));
  const quote = (arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg}"` : arg);
  const result = needsShell
    ? spawnSync([command, ...commandArgs].map(quote).join(" "), {
        stdio: "inherit",
        shell: true,
        ...options,
      })
    : spawnSync(command, commandArgs, { stdio: "inherit", ...options });
  if (result.error) {
    log(`could not start ${command}: ${result.error.message}`);
  }
  return result.status === 0;
}

/** Run a package's bin script with the current Node. */
function runBin(projectDir, packageDir, binName, binArgs) {
  const manifest = readJson(
    join(projectDir, "node_modules", packageDir, "package.json"),
  );
  const bin =
    typeof manifest.bin === "string" ? manifest.bin : manifest.bin[binName];
  const script = join(projectDir, "node_modules", packageDir, bin);
  return run(process.execPath, [script, ...binArgs], { cwd: projectDir });
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function installedVersion(projectDir, packageDir) {
  return readJson(join(projectDir, "node_modules", packageDir, "package.json"))
    .version;
}

function record(name, passed, note) {
  results.push({ name, status: passed ? "PASS" : "FAIL", note });
}

function toPosix(path) {
  return path.replaceAll("\\", "/");
}

/** Build and pack the three packages into `destination`. */
function buildAndPack(destination) {
  heading("Build and pack (needs the repo's toolchain: Node 22.18+, pnpm)");
  const filter = ["--filter", "./packages/*"];
  const ok =
    run("pnpm", [...filter, "build"], { cwd: repoRoot }) &&
    run("pnpm", [...filter, "pack", "--pack-destination", destination], {
      cwd: repoRoot,
    });
  if (!ok) {
    throw new Error("build or pack failed");
  }
}

/** Find the one tarball for each package in `dir`. */
function findTarballs(dir) {
  const files = readdirSync(dir).filter((file) => file.endsWith(".tgz"));
  return Object.fromEntries(
    PACKAGES.map((name) => {
      const matches = files.filter((file) =>
        new RegExp(`^trustjudge-${name}-\\d.*\\.tgz$`).test(file),
      );
      if (matches.length !== 1) {
        throw new Error(
          `expected exactly one trustjudge-${name}-*.tgz in ${dir}, found ${matches.length}`,
        );
      }
      return [name, join(dir, matches[0])];
    }),
  );
}

/**
 * Check what is inside each tarball. Uses the system `tar` (Linux, macOS and
 * Windows 10+ all ship one), run from the tarball's folder so that GNU tar
 * never mistakes a Windows drive letter for a remote host.
 */
function checkTarballContents(tarballs) {
  heading("Tarball contents");
  for (const [name, tarball] of Object.entries(tarballs)) {
    const tar = (tarArgs) =>
      spawnSync("tar", tarArgs, {
        cwd: dirname(tarball),
        encoding: "utf8",
      });
    const listing = tar(["-tzf", tarball.split(/[\\/]/).pop()]);
    if (listing.status !== 0) {
      record(
        `tarball ${name}: contents`,
        false,
        listing.stderr || "tar failed",
      );
      continue;
    }
    const files = listing.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((file) => file.replace(/^package\//, ""));
    const required = [...REQUIRED_FILES, ...(REQUIRED_FILES_EXTRA[name] ?? [])];
    const missing = required.filter((file) => !files.includes(file));
    const forbidden = files.filter((file) => FORBIDDEN_PATHS.test(file));

    const manifest = tar([
      "-xzOf",
      tarball.split(/[\\/]/).pop(),
      "package/package.json",
    ]);
    const unresolved = (
      manifest.stdout.match(/"(workspace|catalog):[^"]*"/g) ?? []
    ).join(", ");

    const problems = [
      missing.length ? `missing: ${missing.join(", ")}` : "",
      forbidden.length ? `should not ship: ${forbidden.join(", ")}` : "",
      unresolved ? `unresolved specifiers in package.json: ${unresolved}` : "",
    ].filter(Boolean);
    log(`${name}: ${files.length} files`);
    record(
      `tarball ${name}: contents`,
      problems.length === 0,
      problems.join("; "),
    );
  }
}

/** Copy the consumer project outside the repo and install the tarballs into it. */
function createProject(workDir, tarballs) {
  heading("Create the consumer project and npm install");
  const projectDir = join(workDir, "project");
  cpSync(join(here, "project"), projectDir, { recursive: true });

  const manifestPath = join(projectDir, "package.json");
  const manifest = readJson(manifestPath);
  manifest.dependencies = Object.fromEntries(
    PACKAGES.map((name) => [
      `@trustjudge/${name}`,
      `file:${toPosix(tarballs[name])}`,
    ]),
  );
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  log(`project: ${projectDir}`);

  const ok = run("npm", ["install", "--no-audit", "--no-fund"], {
    cwd: projectDir,
  });
  record("npm install", ok);
  if (!ok) {
    throw new Error("npm install failed, so nothing else can be checked");
  }
  return projectDir;
}

/** Can the installed Vitest run on this Node? Read its own engines field. */
function vitestSupportsThisNode(projectDir) {
  const require = createRequire(join(projectDir, "package.json"));
  const semver = require("semver");
  const range = readJson(
    join(projectDir, "node_modules", "vitest", "package.json"),
  ).engines?.node;
  return {
    supported: !range || semver.satisfies(process.version, range),
    range,
  };
}

function runChecks(projectDir, tarballs) {
  heading("Plain Node, ES modules");
  record(
    "ESM import (node)",
    run(process.execPath, ["runtime-esm.mjs"], { cwd: projectDir }),
  );

  heading("Plain Node, CommonJS");
  record(
    "CJS require (node)",
    run(process.execPath, ["runtime-cjs.cjs"], { cwd: projectDir }),
  );

  heading("trustjudge CLI through the installed bin");
  // npm puts a launcher for each "bin" entry in node_modules/.bin. Running it
  // is what `npx trustjudge` does, and checks the shebang on Linux and macOS.
  const launcher = join(
    projectDir,
    "node_modules",
    ".bin",
    isWindows ? "trustjudge.cmd" : "trustjudge",
  );
  record(
    "CLI: trustjudge --help",
    existsSync(launcher) && run(launcher, ["--help"], { cwd: projectDir }),
    existsSync(launcher) ? undefined : "npm did not create the bin launcher",
  );

  for (const typescript of TYPESCRIPTS) {
    const version = installedVersion(projectDir, typescript);
    for (const tsconfig of TSCONFIGS) {
      heading(`Types: TypeScript ${version}, ${tsconfig}`);
      record(
        `types: TS ${version}, ${tsconfig}`,
        runBin(projectDir, typescript, "tsc", ["-p", tsconfig]),
      );
    }
  }

  // attw checks that each package's types resolve correctly for every way
  // TypeScript can load it (node10, node16 CJS, node16 ESM, bundler).
  for (const [name, tarball] of Object.entries(tarballs)) {
    heading(`Are the types wrong? @trustjudge/${name}`);
    record(
      `attw: @trustjudge/${name}`,
      runBin(projectDir, "@arethetypeswrong/cli", "attw", [tarball]),
    );
  }

  heading(
    `Playwright ${installedVersion(projectDir, "@playwright/test")} runner`,
  );
  record(
    "Playwright runner",
    runBin(projectDir, "@playwright/test", "playwright", ["test"]),
  );

  const vitestVersion = installedVersion(projectDir, "vitest");
  const { supported, range } = vitestSupportsThisNode(projectDir);
  heading(`Vitest ${vitestVersion} runner`);
  if (supported) {
    record("Vitest runner", runBin(projectDir, "vitest", "vitest", ["run"]));
  } else {
    const note = `Vitest ${vitestVersion} needs Node ${range}, this is ${process.version}`;
    log(`SKIPPED: ${note}`);
    results.push({ name: "Vitest runner", status: "SKIP", note });
  }
}

function printSummary() {
  heading(`Summary (Node ${process.version}, ${process.platform})`);
  const width = Math.max(...results.map((result) => result.name.length));
  for (const { name, status, note } of results) {
    log(`${status.padEnd(4)}  ${name.padEnd(width)}${note ? `  ${note}` : ""}`);
  }
  const failed = results.filter((result) => result.status === "FAIL").length;
  log();
  log(failed ? `${failed} check(s) FAILED` : "All checks passed.");
  return failed === 0;
}

function main() {
  const workDir = mkdtempSync(join(tmpdir(), "trustjudge-consumer-smoke-"));
  try {
    let tarballDir;
    if (args.tarballs) {
      tarballDir = resolve(args.tarballs);
    } else {
      tarballDir = join(workDir, "tarballs");
      mkdirSync(tarballDir);
      buildAndPack(tarballDir);
    }
    const tarballs = findTarballs(tarballDir);
    checkTarballContents(tarballs);
    const projectDir = createProject(workDir, tarballs);
    runChecks(projectDir, tarballs);
  } catch (error) {
    log(
      `\nStopped early: ${error instanceof Error ? error.message : String(error)}`,
    );
    results.push({ name: "smoke run", status: "FAIL", note: "stopped early" });
  } finally {
    process.exitCode = printSummary() ? 0 : 1;
    if (args.keep) {
      log(`Kept the throwaway project in ${workDir}`);
    } else {
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {
        log(
          `Could not delete ${workDir} (a file may still be in use). Delete it by hand.`,
        );
      }
    }
  }
}

main();
