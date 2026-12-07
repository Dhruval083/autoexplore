import { describe, expect, it } from 'vitest';
import { formatTarget, isTextTarget, normaliseTarget, parseTarget, type Target } from '../src/core/selectors/grammar.js';

function read(raw: string): Target {
  const parsed = parseTarget(raw);
  if (!parsed.ok) throw new Error(`"${raw}" should be a target: ${parsed.message}`);
  return parsed.target;
}

function mistake(raw: string): string {
  const parsed = parseTarget(raw);
  if (parsed.ok) throw new Error(`"${raw}" should not be a target`);
  return parsed.message;
}

describe('target grammar', () => {
  it('reads every kind of target and ranks it', () => {
    expect(read('testid=amount-input')).toMatchObject({ tier: 1, segments: [{ type: 'testid', value: 'amount-input' }] });
    expect(read('id=loginButton').tier).toBe(2);
    expect(read('name=amount').tier).toBe(2);
    expect(read('name=notifyMode value=SMS')).toMatchObject({ tier: 3, segments: [{ type: 'name', value: 'notifyMode', withValue: 'SMS' }] });
    expect(read('link=/payNow')).toMatchObject({ tier: 3, segments: [{ type: 'link', path: '/payNow' }] });
    expect(read('type=password').tier).toBe(3);
    expect(read('button[2]')).toMatchObject({ tier: 5, segments: [{ type: 'kind', kind: 'button', position: 2 }] });
    expect(read('card[last]').segments[0]).toMatchObject({ kind: 'card', position: 'last' });
    expect(read('dialog')).toMatchObject({ tier: 5, segments: [{ type: 'container', container: 'dialog', position: undefined }] });
    expect(read('text=Next')).toMatchObject({ tier: 6, segments: [{ type: 'text', text: 'Next' }] });
    expect(read('css=.MuiButton-root > span')).toMatchObject({ tier: 0, segments: [{ type: 'css', selector: '.MuiButton-root > span' }] });
  });

  it('reads a path of containers and ranks it as structure', () => {
    const target = read('testid=payee-table > row[1] > icon button[1]');
    expect(target.tier).toBe(5);
    expect(target.segments.map((segment) => segment.type)).toEqual(['testid', 'kind', 'kind']);
    expect(read('form > textbox[2]').segments).toHaveLength(2);
    expect(read('dialog > text=Confirm > now').segments[1]).toEqual({ type: 'text', text: 'Confirm > now' });
  });

  it('treats "first" as position 1 and keeps kinds made of two words', () => {
    expect(read('button[first]').segments[0]).toMatchObject({ position: 1 });
    expect(read('menu item[3]').segments[0]).toMatchObject({ kind: 'menu item', position: 3 });
  });

  it('writes targets back in one standard spelling', () => {
    expect(normaliseTarget('  form>textbox[ 2 ] ')).toBe('form > textbox[2]');
    expect(normaliseTarget('name=notifyMode   value=SMS')).toBe('name=notifyMode value=SMS');
    expect(formatTarget(read('testid=a > row[last] > button'))).toBe('testid=a > row[last] > button');
    expect(normaliseTarget('not a target at all =')).toBe('not a target at all =');
  });

  it('explains mistakes in plain words', () => {
    expect(mistake('')).toBe('the target is empty');
    expect(mistake('testid=')).toContain('needs the test id');
    expect(mistake('buton[1]')).toBe('unknown word "buton". Did you mean "button"?');
    expect(mistake('button[0]')).toContain('positions start at 1');
    expect(mistake('button[two]')).toContain('is not a position');
    expect(mistake('link=payNow')).toContain('starts with "/"');
    expect(mistake('type=text')).toContain('The only one is type=password');
    expect(mistake('placeholder=Amount')).toContain('placeholder, tooltip or aria-label do not exist');
    expect(mistake('testId=x')).toBe('unknown kind of target "testId=". Did you mean "testid="?');
    expect(mistake('form >')).toContain('missing before or after ">"');
  });

  it('knows which targets depend on the language', () => {
    expect(isTextTarget(read('text=Next'))).toBe(true);
    expect(isTextTarget(read('form > text=Next'))).toBe(true);
    expect(isTextTarget(read('testid=next'))).toBe(false);
  });
});
