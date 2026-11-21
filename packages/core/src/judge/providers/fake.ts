import type { JudgeProvider, JudgeRequest } from "../provider";
import type { ModelSettings } from "../settings";

/**
 * One scripted reply for the FakeProvider:
 * - an object: sent back as JSON text, like a well-behaved model
 * - a string: sent back exactly as-is (use this to simulate garbage replies)
 * - an Error: thrown, like a network failure or rate limit
 * - a function: called with the request, for anything more custom (e.g. hanging forever)
 */
export type FakeReply =
  | { score: number; reasoning: string }
  | string
  | Error
  | ((request: JudgeRequest) => string | Promise<string>);

/**
 * A judge that returns scripted replies and never touches the network.
 * Every test in this repo uses it instead of a real API.
 *
 * Pass one reply to repeat it forever, or a list to return them in order
 * (it throws once the list runs out). Every request is recorded in `calls`,
 * which lets tests prove the judge was NOT called when a precheck fails.
 */
export class FakeProvider implements JudgeProvider {
  readonly name = "fake";
  readonly model: string;
  readonly modelSettings?: ModelSettings;
  readonly calls: JudgeRequest[] = [];

  readonly #replies: FakeReply[];
  readonly #repeat: boolean;

  /**
   * `modelSettings` pretends the fake runs with settings such as an effort,
   * to test how they flow into hashes, calibrations and verdicts.
   */
  constructor(
    replies: FakeReply | FakeReply[],
    options: { model?: string; modelSettings?: ModelSettings } = {},
  ) {
    this.model = options.model ?? "fake-judge";
    if (options.modelSettings !== undefined) {
      this.modelSettings = options.modelSettings;
    }
    this.#repeat = !Array.isArray(replies);
    this.#replies = Array.isArray(replies) ? [...replies] : [replies];
  }

  async complete(request: JudgeRequest): Promise<string> {
    this.calls.push(request);
    const reply = this.#repeat ? this.#replies[0] : this.#replies.shift();

    if (reply === undefined) {
      throw new Error("FakeProvider has no scripted replies left");
    }
    if (reply instanceof Error) {
      throw reply;
    }
    if (typeof reply === "function") {
      return reply(request);
    }
    if (typeof reply === "string") {
      return reply;
    }
    return JSON.stringify(reply);
  }
}
