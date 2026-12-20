import { spawnSync } from "node:child_process";
import { join } from "node:path";
import process from "node:process";
import { describe, expect, it } from "vitest";

const bin = join(import.meta.dirname, "..", "bin", "trustjudge.js");

/** Run the bin the way npm's launcher does: `node bin/trustjudge.js ...`. */
function runBin(args) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
}

describe("trustjudge bin", () => {
  it("runs the CLI from @trustjudge/core", () => {
    const result = runBin(["--help"]);

    expect(result.stderr).toBe("");
    expect(result.stdout).toMatch(
      /^Usage: trustjudge calibrate --provider <anthropic\|openai\|ollama> \[options\]$/m,
    );
    expect(result.status).toBe(0);
  });

  it("passes the arguments and the exit code through", () => {
    const result = runBin(["no-such-command"]);

    expect(result.stderr).toContain("no-such-command");
    expect(result.status).toBe(1);
  });
});
