// Why a step did not work. Thrown by commands and adapters, turned into a failure reason
// for the report by the runner (runner/classify.ts).

export type FailureCode =
  /** No target on the step matched exactly one element. */
  | 'not found'
  /** `on screen` did not see the expected address or element. */
  | 'wrong screen'
  /** The page shows nothing. */
  | 'blank page'
  /** The element was found but stayed disabled. */
  | 'disabled'
  /** An `expect` step did not hold. */
  | 'check failed'
  /** The element was found but the action could not be done on it. */
  | 'action failed'
  /** A wait ran out. */
  | 'timeout'
  /** A shared flow named under `use:` failed. */
  | 'flow failed'
  /** The journey file itself has a mistake. */
  | 'file error'
  /** Every step passed, but the call the play's mock answers was never made (18.4). */
  | 'mock not used';

export class StepFailure extends Error {
  readonly code: FailureCode;
  /** Extra lines for the report. Text-free where they describe the page. */
  readonly detail: string[];

  constructor(code: FailureCode, message: string, detail: string[] = []) {
    super(message);
    this.name = 'StepFailure';
    this.code = code;
    this.detail = detail;
  }
}

/** Turns anything thrown into a StepFailure, keeping one that already is. */
export function asStepFailure(error: unknown, fallback: FailureCode = 'action failed'): StepFailure {
  if (error instanceof StepFailure) return error;
  const message = error instanceof Error ? error.message : String(error);
  const firstLine = message.split('\n')[0] ?? message;
  if (/Timeout \d+ms exceeded/i.test(message)) {
    if (/intercepts pointer events/i.test(message)) return new StepFailure('action failed', 'Something else on the page covers the element, so it could not be clicked.');
    if (/not enabled|element is disabled/i.test(message)) return new StepFailure('disabled', 'The element is there but stayed disabled.');
    return new StepFailure('timeout', `The step did not finish in time. ${firstLine}`);
  }
  return new StepFailure(fallback, firstLine);
}
