#!/usr/bin/env node
// `npx trustjudge` runs this file. It holds no CLI logic of its own: it finds
// the CLI that the installed @trustjudge/core ships (its "bin" entry) and runs
// that, so it always runs whatever CLI core ships.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const corePackageJson = require.resolve("@trustjudge/core/package.json");
const { bin } = require(corePackageJson);

await import(
  pathToFileURL(join(dirname(corePackageJson), bin.trustjudge)).href
);
