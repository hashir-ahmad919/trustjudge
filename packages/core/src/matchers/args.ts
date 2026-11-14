import { TrustjudgeUsageError } from "../errors";

export function requireString(
  matcher: string,
  name: string,
  value: unknown,
): asserts value is string {
  if (typeof value !== "string") {
    throw new TrustjudgeUsageError(
      `${matcher}: ${name} must be a string, got ${value === null ? "null" : typeof value}`,
    );
  }
}

/** A string argument that must also contain something other than whitespace. */
export function requireText(
  matcher: string,
  name: string,
  value: unknown,
): asserts value is string {
  requireString(matcher, name, value);
  if (value.trim() === "") {
    throw new TrustjudgeUsageError(`${matcher}: ${name} must not be empty`);
  }
}
