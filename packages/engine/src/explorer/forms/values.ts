// The value the explorer gives a field, and the ladder of other values to try when the app
// rejects one (docs/ARCHITECTURE.md, 7.14). Plain logic: no browser, so unit tests cover it.
// Hints are page text: they are read here, in memory, and never written anywhere.
import { createHash } from 'node:crypto';
import type { DataRule } from '../../core/index.js';
import type { FormField } from './inpage.js';

export type FillCommand = 'fill' | 'select' | 'pick date' | 'check' | 'uncheck' | 'upload';

export type ChoiceSource = 'screen rule' | 'rule' | 'built in' | 'kind' | 'seed' | 'ladder' | 'person';

export interface Choice {
  command: FillCommand;
  /** The step's own line: `with`, `option`, `date` or `file`. None for check and uncheck. */
  detail: { key: 'with' | 'option' | 'date' | 'file'; value: string } | null;
  source: ChoiceSource;
}

export interface ChoiceContext {
  /** The name of the screen the form is on, as rules for one screen name it. */
  screen: string;
  rules: readonly DataRule[];
  otp: string;
  uploadFile: string;
}

/** A field's own words: test id, name, id and English label, lower case. What `field looks like` matches. */
export function fieldWords(field: Pick<FormField, 'ids' | 'description'>): string {
  return [field.ids.testId, field.ids.name, field.ids.id, field.description.label]
    .filter((part): part is string => part !== null && part !== '')
    .join(' ')
    .toLowerCase();
}

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** True when a word of a rule appears in the field's words, as a whole word or part of an id (`amount-input`). */
function mentions(words: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}|${escaped}($|[^a-z0-9])`, 'i').test(words);
}

/** The first rule for the field: one for this field of this screen, then `field looks like` in file order. */
export function ruleFor(field: Pick<FormField, 'ids' | 'description'>, context: Pick<ChoiceContext, 'screen' | 'rules'>): DataRule | null {
  const label = plain(field.description.label);
  const own = context.rules.find((rule) => rule.screen !== undefined && plain(rule.screen) === plain(context.screen) && plain(rule.field ?? '') === label);
  if (own) return own;
  const words = fieldWords(field);
  return context.rules.find((rule) => rule.screen === undefined && rule.looksLike.some((word) => mentions(words, word))) ?? null;
}

const CURRENT_PASSWORD = /\b(current|existing|old|present)\b/;
const NEW_PASSWORD = /\b(new|confirm|re-?enter|repeat|retype|again)\b/;
export const BUILT_IN_NEW_PASSWORD = 'Newpass2026';

const NUMERIC_WORDS = /\b(amount|amt|income|salary|sum|price|quantity|qty|number of)\b/;

function isNumberField(field: FormField): boolean {
  const { type, inputMode } = field.limits;
  return type === 'number' || inputMode === 'numeric' || inputMode === 'decimal';
}

/** A currency code or sign: `SGD`, `S$`, `$`, `€`. */
const CURRENCY = /(^|[^a-z])(sgd|usd|eur|gbp|aud|nzd|hkd|myr|idr|inr|cny|rmb|jpy|thb|php|vnd|krw|twd|chf|cad)([^a-z]|$)|[$€£¥₹]/i;
/** A placeholder that is an amount: `0.00`, `1,000.00`. */
const AMOUNT_PLACEHOLDER = /^\d{1,3}([,.]\d{3})*[.,]\d{2}$/;
/** A card number field: `Card number`, `cardNo`, `card-num`. */
const CARD_NUMBER = /card[\s_-]*(number|no\b|num)/;

/**
 * True when a text field takes money: its label or a hint (helper text, placeholder, the
 * `SGD` beside it) names a currency, its placeholder is an amount, or it asks for a decimal.
 */
function takesMoney(field: FormField): boolean {
  if (CURRENCY.test(field.description.label)) return true;
  if (field.hints.some((hint) => CURRENCY.test(hint) || AMOUNT_PLACEHOLDER.test(hint.trim()))) return true;
  return field.limits.inputMode === 'decimal';
}

/** A made-up card number that passes the Luhn check, `length` digits long: never a real card. */
export function madeUpCardNumber(length: number): string {
  const body = `4${'0'.repeat(Math.max(length, 2) - 2)}`;
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    // From the right of the full number, every second digit is doubled; the check digit is not.
    let digit = Number(body[body.length - 1 - index]);
    if (index % 2 === 0) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return `${body}${(10 - (sum % 10)) % 10}`;
}

/** The built-in value for a text field, or the value by kind when no built-in rule fits. */
function builtIn(field: FormField): { value: string; source: ChoiceSource } {
  const words = fieldWords(field);
  if (field.kind === 'password') {
    if (CURRENT_PASSWORD.test(words)) return { value: '${login.password}', source: 'built in' };
    if (NEW_PASSWORD.test(words)) return { value: BUILT_IN_NEW_PASSWORD, source: 'built in' };
    return { value: '${login.password}', source: 'built in' };
  }
  if (field.limits.type === 'email' || /e-?mail/.test(words)) return { value: 'test.user@example.com', source: 'built in' };
  if (/\b(amount|amt)\b/.test(words) || /amount/.test(words)) return { value: '25.00', source: 'built in' };
  if (field.limits.type === 'tel' || /\b(mobile|phone|tel)\b/.test(words)) return { value: '81234567', source: 'built in' };
  if (field.limits.type === 'url') return { value: 'https://example.com', source: 'built in' };
  if (CARD_NUMBER.test(words)) return { value: madeUpCardNumber(Math.min(field.limits.maxLength ?? 16, 16)), source: 'built in' };
  if (NUMERIC_WORDS.test(words)) return { value: '100', source: 'kind' };
  // An amount with no "amount" in its words: "(SGD)" in the label, "S$" beside it, "0.00" in it.
  if (takesMoney(field)) return { value: '25.00', source: 'built in' };
  if (isNumberField(field)) return { value: '100', source: 'kind' };
  return { value: 'Test', source: 'kind' };
}

function fits(field: FormField, value: string): boolean {
  if (value.startsWith('${')) return true;
  return field.limits.maxLength === null || value.length <= field.limits.maxLength;
}

function cut(field: FormField, value: string): string {
  return fits(field, value) ? value : value.slice(0, field.limits.maxLength ?? value.length);
}

/**
 * What to do with a field on the first pass, or null to leave it as it is. `dataList` gives
 * the position picked for a dropdown or autocomplete that holds data (a seeded pick, made by
 * the caller who knows how many options there are).
 */
export function firstChoice(field: FormField, context: ChoiceContext, dataList: number | null = null): Choice | null {
  if (!field.enabled || field.readOnly) return null;
  const rule = ruleFor(field, context);
  const source: ChoiceSource = rule?.screen !== undefined ? 'screen rule' : 'rule';
  switch (field.kind) {
    case 'otp':
      return { command: 'fill', detail: { key: 'with', value: rule?.use ?? context.otp }, source: rule ? source : 'seed' };
    case 'upload':
      if (field.filled && !rule) return null;
      return { command: 'upload', detail: { key: 'file', value: rule?.use ?? context.uploadFile }, source: rule ? source : 'seed' };
    case 'date':
      return { command: 'pick date', detail: { key: 'date', value: rule?.use ?? 'tomorrow' }, source: rule ? source : 'kind' };
    case 'checkbox':
    case 'switch': {
      if (rule) {
        const on = /^(yes|true|on|tick|ticked|checked)$/i.test(rule.use.trim());
        if (on === field.filled) return null;
        return { command: on ? 'check' : 'uncheck', detail: null, source };
      }
      return field.required && !field.filled ? { command: 'check', detail: null, source: 'kind' } : null;
    }
    case 'select':
    case 'radio':
    case 'autocomplete': {
      if (rule) return { command: 'select', detail: { key: 'option', value: rule.use.trim() }, source };
      if (field.filled && !field.invalid) return null;
      const position = dataList ?? 1;
      return { command: 'select', detail: { key: 'option', value: String(position) }, source: 'kind' };
    }
    case 'password': {
      const value = rule?.use ?? builtIn(field).value;
      return { command: 'fill', detail: { key: 'with', value }, source: rule ? source : 'built in' };
    }
    default: {
      if (rule) return { command: 'fill', detail: { key: 'with', value: rule.use }, source };
      if (field.filled && !field.invalid) return null;
      const value = builtIn(field);
      return { command: 'fill', detail: { key: 'with', value: cut(field, value.value) }, source: value.source };
    }
  }
}

/** A text the app gives as an example: the words after "for example", "e.g." or "such as", or a placeholder that looks like a value. */
export function examplesIn(hints: readonly string[]): string[] {
  const found: string[] = [];
  const add = (value: string): void => {
    const clean = value.replace(/^["'“‘(]+|["'”’).,;:]+$/g, '');
    if (clean !== '' && clean.length <= 64 && !found.includes(clean)) found.push(clean);
  };
  for (const hint of hints) {
    for (const match of hint.matchAll(/(?:for example|for instance|e\.g\.?|eg\.|such as)[:,]?\s+(\S+)/gi)) add(match[1] ?? '');
    // A placeholder or helper that is itself a value: one word with a digit or an @ in it.
    if (!/\s/.test(hint.trim()) && /[0-9@]/.test(hint)) add(hint.trim());
  }
  return found;
}

/** Lengths the field's limits and hints name, from 1 to 64: "8 or 11", "7 to 14 digits", "8-24 characters". */
export function lengthsIn(field: Pick<FormField, 'limits' | 'hints'>): number[] {
  const lengths: number[] = [];
  const add = (value: number | null): void => {
    if (value !== null && Number.isInteger(value) && value >= 1 && value <= 64 && !lengths.includes(value)) lengths.push(value);
  };
  add(field.limits.minLength);
  for (const hint of field.hints) for (const match of hint.matchAll(/\d+/g)) add(Number(match[0]));
  add(field.limits.maxLength);
  return lengths.sort((a, b) => a - b);
}

const DIGITS = '1234567890'.repeat(7);
const UPPER = 'AB12CD34EF56GH78IJ90KL12MN34PQ56RS78TU90VW12XY34ZA56BC78DE90FG12HJ34';
const MIXED = `Test${DIGITS}`;

/** Other values for a text field the app flagged, best first, leaving out those already tried. At most 8. */
export function ladderFor(field: FormField, tried: readonly string[]): string[] {
  const candidates: string[] = [];
  const add = (value: string): void => {
    if (value !== '' && fits(field, value) && !candidates.includes(value) && !tried.includes(value)) candidates.push(value);
  };
  for (const example of examplesIn(field.hints)) add(example);
  const words = fieldWords(field);
  if (field.limits.type === 'email' || /e-?mail/.test(words)) add('test.user@example.com');
  for (const length of lengthsIn(field)) {
    add(DIGITS.slice(0, length));
    add(UPPER.slice(0, length));
    add(MIXED.slice(0, Math.max(length, 5)).slice(0, length));
  }
  if (isNumberField(field) || NUMERIC_WORDS.test(words)) {
    for (const value of ['1', '100', '1000', '10000', '100000', '1000000', '10.00']) add(value);
  }
  for (const value of ['Test1234', 'TEST', 'test', '12345678']) add(value);
  return candidates.slice(0, 8);
}

/**
 * The other options of a dropdown or radio group to try, as `option:` values, leaving out
 * those tried and the positions that cannot be picked (`disabled`: group headings).
 */
export function optionLadder(options: number | null, tried: readonly string[], disabled: readonly number[] = []): string[] {
  const total = options ?? 4;
  const candidates: string[] = [];
  for (let position = 1; position <= total && candidates.length < 8; position += 1) {
    if (!tried.includes(String(position)) && !disabled.includes(position)) candidates.push(String(position));
  }
  return candidates;
}

export const DATE_LADDER = ['tomorrow', 'today', 'in 7 days'];

/** A position from 1 to `count`, the same on every crawl for the same seed and key (P-05). */
export function seededPosition(randomSeed: number, key: string, count: number): number {
  if (count <= 1) return 1;
  const digest = createHash('sha1').update(`${randomSeed}:${key}`).digest();
  return (digest.readUInt32BE(0) % count) + 1;
}

/** The value a step takes, as the journey writes it. */
export function choiceValue(choice: Choice): string {
  return choice.detail?.value ?? (choice.command === 'check' ? 'yes' : choice.command === 'uncheck' ? 'no' : '');
}
