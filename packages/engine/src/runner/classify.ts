// The failure classifier: fixed rules that turn what went wrong into one of the reasons
// listed in docs/ARCHITECTURE.md, section 8. No guessing and no AI: the same facts always
// give the same reason.
import type { FailureCode, InvalidField, StepFailure } from '../core/index.js';
import type { FailureReason } from '../report/index.js';

export interface FailureFacts {
  failure: StepFailure;
  /** Name of the shared flow the failing step belongs to, when it is not the journey's own step. */
  inFlow?: string;
  /** True when the page showed nothing at the moment of the failure. */
  blank: boolean;
  /** Uncaught page errors and 5xx replies seen during the failing step and the one before it. */
  appErrors: string[];
  /** Fields the app marks as invalid at the moment of the failure. */
  invalidFields: InvalidField[];
  /** True when the journey checks for errors itself (`expect error on`), so marked fields are intended. */
  expectsErrors: boolean;
  /** What was still going on when the wait before the failing step ran out. Empty when the page was quiet. */
  unsettled: string[];
  /** Set when the address changed but the page never did (B-04). The address reached. */
  addressNotPage?: string;
}

export interface Classified {
  reason: FailureReason;
  message: string;
  detail: string[];
  /** The reason inside the shared flow, when the failing step belongs to one. */
  cause?: FailureReason;
}

const BY_CODE: Record<FailureCode, FailureReason> = {
  'not found': 'Element not found',
  'wrong screen': 'Wrong screen',
  'blank page': 'Blank page',
  disabled: 'Element disabled',
  'check failed': 'Check failed',
  'action failed': 'Step could not be done',
  timeout: 'Timeout',
  'flow failed': 'Shared flow failed',
  'file error': 'Journey file error',
  'mock not used': 'Mock not used',
};

/** Codes for which a field marked invalid is the likely real cause. */
const BLOCKED_BY_VALIDATION: ReadonlySet<FailureCode> = new Set(['not found', 'wrong screen', 'disabled', 'check failed', 'timeout']);

function own(facts: FailureFacts): Classified {
  const { failure } = facts;
  const what = [failure.message, ...failure.detail];

  if (failure.code === 'file error') return { reason: 'Journey file error', message: failure.message, detail: failure.detail };

  // Every step passed: what the page shows at the end is not the reason.
  if (failure.code === 'mock not used') return { reason: 'Mock not used', message: failure.message, detail: failure.detail };

  if (facts.blank || failure.code === 'blank page') {
    const detail = failure.code === 'blank page' ? [...failure.detail] : [`The step failed with: ${failure.message}`, ...failure.detail];
    for (const error of facts.appErrors) detail.push(`The app reported: ${error}`);
    return { reason: 'Blank page', message: 'The page shows nothing: no text and no controls outside the header and menu.', detail };
  }

  if (facts.appErrors.length > 0) {
    return {
      reason: 'App error',
      message: `The app reported an error: ${facts.appErrors[0]}`,
      detail: [...facts.appErrors.slice(1).map((error) => `Also: ${error}`), `The step then failed with: ${failure.message}`, ...failure.detail],
    };
  }

  if (facts.addressNotPage !== undefined) {
    return {
      reason: 'Address changed, page did not',
      message: `The address changed to ${facts.addressNotPage}, but the page kept showing the screen before it.`,
      detail: ['The next page may never have loaded.', `The step then failed with: ${failure.message}`, ...failure.detail],
    };
  }

  if (facts.invalidFields.length > 0 && !facts.expectsErrors && BLOCKED_BY_VALIDATION.has(failure.code)) {
    const fields = facts.invalidFields.map((field) => field.target).join(', ');
    return {
      reason: 'Unexpected validation error',
      message: `The app marks ${facts.invalidFields.length === 1 ? 'a field' : `${facts.invalidFields.length} fields`} as invalid: ${fields}.`,
      detail: [`The step then failed with: ${failure.message}`, ...failure.detail],
    };
  }

  if (facts.unsettled.length > 0 && failure.code !== 'check failed' && failure.code !== 'action failed') {
    return {
      reason: 'Timeout',
      message: `The page did not go quiet before this step: ${facts.unsettled.join(', ')}.`,
      detail: [`The step then failed with: ${failure.message}`, ...failure.detail],
    };
  }

  return { reason: BY_CODE[failure.code], message: failure.message, detail: failure.detail.length > 0 ? failure.detail : what.slice(1) };
}

export function classify(facts: FailureFacts): Classified {
  const inner = own(facts);
  if (facts.inFlow === undefined || inner.reason === 'Journey file error') return inner;
  return {
    reason: 'Shared flow failed',
    message: `The shared flow "${facts.inFlow}" failed, so the journey could not run. ${inner.reason}: ${inner.message}`,
    detail: inner.detail,
    cause: inner.reason,
  };
}
