import { describe, expect, it } from 'vitest';
import { parseTarget, type Segment } from '../src/core/selectors/grammar.js';
import { targetsToWrite } from '../src/core/selectors/ladder.js';

function segments(raw: string): Segment[] {
  const parsed = parseTarget(raw);
  if (!parsed.ok) throw new Error(`${raw}: ${parsed.message}`);
  return parsed.target.segments;
}

const offered = (targets: string[], text: string | null = null) => ({ targets: targets.map(segments), text: text === null ? null : segments(text) });

describe('which targets a step gets', () => {
  it('writes a test id, an id or a name alone', () => {
    expect(targetsToWrite(offered(['testid=amount', 'name=amount', 'form > textbox[2]'], 'text=Amount'), 'when weak')).toEqual(['testid=amount']);
    expect(targetsToWrite(offered(['id=loginButton', 'form > button[last]'], 'text=Log in'), 'when weak')).toEqual(['id=loginButton']);
    expect(targetsToWrite(offered(['name=accountNumber', 'form > textbox[3]']), 'when weak')).toEqual(['name=accountNumber']);
  });

  it('gives a weak target fallbacks of other families, and the text last', () => {
    expect(targetsToWrite(offered(['link=/servicesHome', 'nav > link=/servicesHome', 'nav > link[4]', 'header > link[4]', 'link[4]'], 'text=Services'), 'when weak')).toEqual([
      'link=/servicesHome',
      'nav > link=/servicesHome',
      'nav > link[4]',
      'text=Services',
    ]);
  });

  it('never writes two targets that say the same thing in another scope', () => {
    expect(targetsToWrite(offered(['form > textbox[3]', 'main > textbox[3]', 'textbox[3]']), 'when weak')).toEqual(['form > textbox[3]']);
    expect(targetsToWrite(offered(['main > card[2]', 'card[2]'], 'text=To my accounts'), 'when weak')).toEqual(['main > card[2]', 'text=To my accounts']);
  });

  it('writes at most three text-free targets', () => {
    const written = targetsToWrite(offered(['type=password', 'name=channel value=EMAIL', 'link=/a', 'form > password[1]', 'nav > link=/a']), 'when weak');
    expect(written).toEqual(['type=password', 'form > password[1]', 'nav > link=/a']);
  });

  it('adds fallbacks to a strong target only when the config asks for them, and never text', () => {
    expect(targetsToWrite(offered(['testid=amount', 'name=amount', 'form > textbox[2]'], 'text=Amount'), 'always')).toEqual(['testid=amount', 'name=amount', 'form > textbox[2]']);
  });

  it('falls back to the text when nothing else finds the element', () => {
    expect(targetsToWrite(offered([], 'text=Show all saved'), 'when weak')).toEqual(['text=Show all saved']);
    expect(targetsToWrite(offered([]), 'when weak')).toEqual([]);
  });
});
