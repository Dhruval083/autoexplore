// What a visual check came to, as the run record and the report keep it. It lives in the core
// because the visual providers write it and the report reads it, and neither imports the other
// (docs/ARCHITECTURE.md, sections 2 and 12).

/**
 * - `matched`: the same as the baseline.
 * - `different`: different from the baseline; a person decides in Applitools.
 * - `new baseline`: there was no baseline, and this picture became it.
 * - `new, not saved`: there was no baseline, and "save new tests" is off.
 * - `not sent`: the check could not be sent, or no result came back.
 */
export type VisualOutcome = 'matched' | 'different' | 'new baseline' | 'new, not saved' | 'not sent';

export interface VisualResult {
  /** The journey's id, as in the run's plan. */
  journey: string;
  /** The snapshot's name: the name on the step, or the screen's. */
  snapshot: string;
  /** The Applitools test name. */
  test: string;
  /** Applitools application name. */
  app: string;
  /** Baseline environment name, such as chrome1440x900. */
  environment: string;
  outcome: VisualOutcome;
  /** Set when an accessibility check ran and did not pass. */
  accessibilityFailed?: boolean;
  /** Link to the test in Applitools. */
  url?: string;
  /** Why it was not sent, in words. */
  note?: string;
}

export interface VisualRecord {
  /** Which provider made the checks: "Applitools" or "local screenshots". */
  provider: string;
  /** One line for the report, such as why uploads stopped. */
  note?: string;
  results: VisualResult[];
}
