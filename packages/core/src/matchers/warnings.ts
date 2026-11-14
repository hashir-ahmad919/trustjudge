// One-line warnings to the console. Framework-free: every test runner shows
// console.warn output. The same text is also put on the verdict, so adapters
// can attach it to their reports.

const alreadyWarned = new Set<string>();

/** Print a warning every time (e.g. judge samples disagreed on this input). */
export function warn(message: string): void {
  console.warn(message);
}

/** Print a warning once per process (e.g. a stale calibration, the same for every test). */
export function warnOnce(message: string): void {
  if (!alreadyWarned.has(message)) {
    alreadyWarned.add(message);
    console.warn(message);
  }
}
