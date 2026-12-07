import type { StringKey } from '../i18n/strings';
import { amountError, DAILY_TRANSFER_LIMIT, patternError, patterns, requiredError, SRS_YEARLY_CAP, wholeNumberError } from './validation';

export type FieldRule = (value: string) => StringKey | null;

/**
 * The rule of every single field in the sample bank, by name. Pages use these directly, and
 * app/flows.ts lists a good and a bad value for each one, so the answer key in
 * GROUND_TRUTH.md is checked against the very same functions (test/flows.test.ts).
 */
export const fieldRules = {
  required: requiredError,
  mobile: (value) => patternError(value, patterns.mobile, 'err.mobile'),
  nric: (value) => patternError(value, patterns.nric, 'err.nric'),
  uen: (value) => patternError(value, patterns.uen, 'err.uen'),
  vpa: (value) => patternError(value, patterns.vpa, 'err.vpa'),
  accountNumber: (value) => patternError(value, patterns.accountNumber, 'err.accountNumber'),
  swift: (value) => patternError(value, patterns.swift, 'err.swift'),
  billReference: (value) => patternError(value, patterns.billReference, 'err.billReference'),
  email: (value) => patternError(value, patterns.email, 'err.email'),
  newPassword: (value) => patternError(value, patterns.password, 'err.passwordFormat'),
  amount: (value) => amountError(value, DAILY_TRANSFER_LIMIT),
  srsAmount: (value) => {
    const error = amountError(value, SRS_YEARLY_CAP);
    return error === 'err.amountLimit' ? 'err.srsCap' : error;
  },
  wholeNumber: wholeNumberError,
} satisfies Record<string, FieldRule>;

export type FieldRuleName = keyof typeof fieldRules;
