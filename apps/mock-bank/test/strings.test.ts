import { describe, expect, it } from 'vitest';
import { strings } from '../src/i18n/strings';

/** Placeholders like {limit} that a text expects the page to fill in. */
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();

describe('texts', () => {
  const entries: Array<[string, readonly [string, string]]> = Object.entries(strings);

  it('have an English and a Chinese version', () => {
    for (const [key, [english, chinese]] of entries) {
      expect(english.trim(), key).not.toBe('');
      expect(chinese.trim(), key).not.toBe('');
    }
  });

  it('use the same placeholders in both languages', () => {
    for (const [key, [english, chinese]] of entries) expect(placeholders(chinese), key).toEqual(placeholders(english));
  });

  it('differ between the two languages, so a text-based target would break', () => {
    const same = entries.filter(([, [english, chinese]]) => english === chinese).map(([key]) => key);
    expect(same).toEqual([]);
  });
});
