/** Result of a cheap deterministic check that runs before any judge call. */
export type PrecheckResult = { ok: true } | { ok: false; reason: string };
