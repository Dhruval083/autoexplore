import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { closest, didYouMean, editDistance, formatDuration, GENERATED_ID_PATTERNS, looksGeneratedId, parseDuration, parseYesNo, slug } from '../src/core/text.js';

describe('text helpers', () => {
  it('counts the edits between two words', () => {
    expect(editDistance('click', 'click')).toBe(0);
    expect(editDistance('clik', 'click')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('wiht', 'with')).toBe(1);
    expect(editDistance('clcik', 'click')).toBe(1);
  });

  it('offers the closest known word only for a likely typo', () => {
    const known = ['click', 'fill', 'select', 'expect visible'];
    expect(closest('clik', known)).toBe('click');
    expect(closest('SELECT', known)).toBe('select');
    expect(closest('banana', known)).toBeUndefined();
    expect(didYouMean('fil', known)).toBe(' Did you mean "fill"?');
    expect(didYouMean('banana', known)).toBe('');
  });

  it('reads times the way people write them', () => {
    expect(parseDuration('300 ms')).toBe(300);
    expect(parseDuration('15 seconds')).toBe(15_000);
    expect(parseDuration('1 second')).toBe(1000);
    expect(parseDuration('1.5s')).toBe(1500);
    expect(parseDuration('5 minutes')).toBe(300_000);
    expect(parseDuration('2h')).toBe(7_200_000);
    expect(parseDuration('soon')).toBeUndefined();
    expect(parseDuration('15')).toBeUndefined();
  });

  it('writes times for reports', () => {
    expect(formatDuration(250)).toBe('250 ms');
    expect(formatDuration(1400)).toBe('1.4 s');
    expect(formatDuration(125_000)).toBe('2 min 05 s');
    expect(formatDuration(3_780_000)).toBe('1 h 03 min');
  });

  it('makes file-safe names', () => {
    expect(slug('Pay & transfer')).toBe('pay-transfer');
    expect(slug('  PayNow (mobile)  ')).toBe('paynow-mobile');
  });

  it('reads yes and no', () => {
    expect(parseYesNo('yes')).toBe(true);
    expect(parseYesNo(' No ')).toBe(false);
    expect(parseYesNo('maybe')).toBeUndefined();
  });
});

describe('ids a library makes up while the page is drawn (B-35)', () => {
  it('knows the ids of React in every version, of Material UI, plain numbers and UUIDs', () => {
    for (const id of [':r1j:', ':R2a:', '«r1j»', '«R5»', '_r_1j_', 'mui-12', '42', '123e4567-e89b-12d3-a456-426614174000']) expect(looksGeneratedId(id), id).toBe(true);
    for (const id of ['loginButton', 'amount', 'r1j', 'user-2fa', 'step-3']) expect(looksGeneratedId(id), id).toBe(false);
  });

  it('has the same patterns in the page script, which cannot import them', () => {
    const script = readFileSync(new URL('../src/core/inpage/script.ts', import.meta.url), 'utf8');
    for (const pattern of GENERATED_ID_PATTERNS) expect(script).toContain(String(pattern));
  });
});
