// Small text helpers shared by the whole engine. Nothing here knows about journeys or pages.

/**
 * Number of edits that turn one word into the other. An edit is one letter added, removed or
 * changed, or two neighbouring letters swapped ("wiht" for "with"), the most common typo.
 */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  const at = (i: number, j: number): number => rows[i]?.[j] ?? 0;
  for (let j = 0; j <= b.length; j += 1) (rows[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, at(i - 2, j - 2) + 1);
      (rows[i] as number[])[j] = best;
    }
  }
  return at(a.length, b.length);
}

/** The known word closest to what was typed, when it is close enough to be a likely typo. */
export function closest(typed: string, known: readonly string[]): string | undefined {
  const wanted = typed.toLowerCase();
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const word of known) {
    const distance = editDistance(wanted, word.toLowerCase());
    if (distance < bestDistance) {
      best = word;
      bestDistance = distance;
    }
  }
  const allowed = Math.max(1, Math.floor(wanted.length / 3));
  return best !== undefined && bestDistance <= allowed ? best : undefined;
}

/** ` Did you mean "click"?`, or an empty text when nothing is close. */
export function didYouMean(typed: string, known: readonly string[]): string {
  const word = closest(typed, known);
  return word ? ` Did you mean "${word}"?` : '';
}

const DURATION = /^(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?)$/i;

/** Reads `300 ms`, `15 seconds`, `5 minutes`, `2h`. Returns milliseconds, or undefined when it is not a time. */
export function parseDuration(text: string): number | undefined {
  const match = DURATION.exec(text.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = (match[2] ?? '').toLowerCase();
  if (unit.startsWith('ms') || unit.startsWith('milli')) return Math.round(amount);
  if (unit.startsWith('h')) return Math.round(amount * 3_600_000);
  if (unit.startsWith('m')) return Math.round(amount * 60_000);
  return Math.round(amount * 1000);
}

/** `1.4 s`, `2 min 05 s`: for reports and the terminal. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  if (minutes < 60) return `${minutes} min ${String(rest).padStart(2, '0')} s`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes - hours * 60).padStart(2, '0')} min`;
}

/** `Pay & transfer` becomes `pay-transfer`. Letters outside a to z and digits are dropped. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** True for `yes`, false for `no`, undefined for anything else. Settings files use these two words. */
export function parseYesNo(text: string): boolean | undefined {
  const value = text.trim().toLowerCase();
  if (value === 'yes' || value === 'true' || value === 'on') return true;
  if (value === 'no' || value === 'false' || value === 'off') return false;
  return undefined;
}

/**
 * Ids that a library makes up while the page is drawn, which change when the page is drawn in
 * another order: React's `useId` (`:r1j:` in React 18, `«r1j»` in React 19.0 and 19.1,
 * `_r_1j_` from React 19.2), Material UI's `mui-12`, plain numbers, and UUIDs. Never used as a
 * target (B-35). The page script keeps the same patterns in `looksGenerated` (script.ts).
 */
export const GENERATED_ID_PATTERNS: readonly RegExp[] = [
  /^:[rR][0-9a-zA-Z]*:/,
  /^«[rR][0-9a-zA-Z]*»/,
  /^_[rR]_[0-9a-zA-Z]*_/,
  /^mui-\d+/,
  /^\d+$/,
  /[0-9a-f]{8}-[0-9a-f]{4}/,
];

export function looksGeneratedId(value: string): boolean {
  return GENERATED_ID_PATTERNS.some((pattern) => pattern.test(value));
}

/** Dates and times as pages write them: `31/12/2026`, `2026-12-31`, `31 Dec 2026`, `09:05`. */
export const DATE_OR_TIME = /\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}|\d{1,2}:\d{2}(?::\d{2})?|\d{1,2}\s+\p{L}{3,9}\.?,?\s+\d{2,4}/gu;
