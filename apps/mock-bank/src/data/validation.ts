import type { StringKey } from '../i18n/strings';

/**
 * Every input rule of the sample bank, as plain functions. A rule returns the key of the error
 * message, or null when the value is fine. The same rules are listed in GROUND_TRUTH.md so the
 * explorer's negative journeys can be measured against them.
 */

export const DAILY_TRANSFER_LIMIT = 5000;
export const SRS_YEARLY_CAP = 15300;

/** Lowest yearly income (SGD) accepted for each card type on "Apply for a card". */
export const CARD_MINIMUM_INCOME: Record<string, number> = { CLASSIC: 30000, GOLD: 50000, PLATINUM: 120000 };

export const UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
export const UPLOAD_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg'];

export const patterns = {
  mobile: /^\+65[89]\d{7}$/,
  nric: /^[STFG]\d{7}[A-Z]$/,
  uen: /^\d{8,9}[A-Z]$/,
  vpa: /^[\w.-]+@[\w.-]+$/,
  accountNumber: /^\d{7,14}$/,
  swift: /^[A-Z0-9]{8}([A-Z0-9]{3})?$/,
  billReference: /^\d{8,12}$/,
  password: /^(?=.*[A-Za-z])(?=.*\d).{8,24}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
} as const;

export function requiredError(raw: string): StringKey | null {
  return raw.trim() === '' ? 'err.required' : null;
}

export function patternError(raw: string, pattern: RegExp, message: StringKey): StringKey | null {
  if (raw.trim() === '') return 'err.required';
  return pattern.test(raw.trim()) ? null : message;
}

export function amountError(raw: string, max: number = DAILY_TRANSFER_LIMIT): StringKey | null {
  const text = raw.trim();
  if (text === '') return 'err.required';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'err.amountFormat';
  const value = Number(text);
  if (value <= 0) return 'err.amountPositive';
  if (value > max) return 'err.amountLimit';
  return null;
}

/** A whole number of dollars, no cents: used for yearly income. */
export function wholeNumberError(raw: string): StringKey | null {
  const text = raw.trim();
  if (text === '') return 'err.required';
  return /^\d+$/.test(text) ? null : 'err.wholeNumber';
}

export function incomeError(raw: string, cardType: string): StringKey | null {
  const format = wholeNumberError(raw);
  if (format) return format;
  const minimum = CARD_MINIMUM_INCOME[cardType] ?? 0;
  return Number(raw.trim()) < minimum ? 'err.incomeTooLow' : null;
}

export function fileError(name: string, bytes: number): StringKey | null {
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!UPLOAD_EXTENSIONS.includes(extension)) return 'err.fileType';
  if (bytes > UPLOAD_MAX_BYTES) return 'err.fileSize';
  return null;
}

/** True when no rule in the list reports an error. */
export function allValid(errors: Array<StringKey | null>): boolean {
  return errors.every((error) => error === null);
}
