import type { JudgeRequest } from "../../src";

export interface SeenBlock {
  name: string;
  text: string;
}

/**
 * Read the data blocks out of a judge request the way the judge is told to:
 * only tags that end in this request's marker open or close a block.
 *
 * Strict on purpose: it throws unless the user message is nothing but marked
 * blocks separated by blank lines, and the system prompt names the marker. So
 * a test cannot pass on a prompt the judge would read differently.
 */
export function readBlocks(request: JudgeRequest): {
  marker: string;
  blocks: SeenBlock[];
} {
  const { user } = request;
  const marker = /^<[a-z_]+-([0-9a-f]{8})>\n/.exec(user)?.[1];
  if (marker === undefined) {
    throw new Error(`user message does not open a marked block:\n${user}`);
  }
  if (!request.system.includes(`only a tag ending in -${marker}`)) {
    throw new Error(`the system prompt does not name the marker ${marker}`);
  }

  const blocks: SeenBlock[] = [];
  let open: { name: string; start: number } | undefined;
  let end = 0;
  for (const tag of user.matchAll(
    new RegExp(`<(/?)([a-z_]+)-${marker}>`, "g"),
  )) {
    const [whole, slash, name = ""] = tag;
    if (slash === "") {
      if (open !== undefined) {
        throw new Error(`block ${name} opens inside block ${open.name}`);
      }
      const between = user.slice(end, tag.index);
      if (between !== (blocks.length === 0 ? "" : "\n\n")) {
        throw new Error(`text outside any block: ${JSON.stringify(between)}`);
      }
      open = { name, start: tag.index + whole.length };
    } else {
      if (open?.name !== name) {
        throw new Error(`${whole} does not close the open block`);
      }
      const inside = user.slice(open.start, tag.index);
      if (!inside.startsWith("\n") || !inside.endsWith("\n")) {
        throw new Error(`block ${name} is not on its own lines`);
      }
      blocks.push({ name, text: inside.slice(1, -1) });
      open = undefined;
      end = tag.index + whole.length;
    }
  }
  if (open !== undefined || end !== user.length) {
    throw new Error("the user message does not end with a closed block");
  }
  return { marker, blocks };
}

/** The text of the one block called `name`. Throws if there is not exactly one. */
export function blockText(request: JudgeRequest, name: string): string {
  const found = readBlocks(request).blocks.filter((b) => b.name === name);
  if (found.length !== 1) {
    throw new Error(`expected one ${name} block, found ${found.length}`);
  }
  return found[0]!.text;
}
