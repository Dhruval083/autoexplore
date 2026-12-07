// Which of an element's targets are written on a step (docs/ARCHITECTURE.md, section 6.3).
// The page script (core/inpage/ladder.ts) offers the candidates, best first, each one tried
// on the page. This file chooses among them. It is plain logic, with no browser in it.
import type { ElementDescription } from '../inpage/types.js';
import { formatTarget, type Segment } from './grammar.js';

/**
 * Targets of the same family say the same thing in a different scope: `form > textbox[3]`
 * and `main > textbox[3]`. A second one adds no safety. It could even match another element
 * after the page has changed, and the step would then count as healed while it does the
 * wrong thing. So a step gets at most one target of each family.
 */
function familyOf(segments: readonly Segment[]): string {
  const last = segments[segments.length - 1];
  if (!last) return 'none';
  if (segments.length > 1 || last.type === 'kind' || last.type === 'container') return last.type === 'link' ? 'place and link' : 'place and position';
  if (last.type === 'name') return last.withValue === undefined ? 'name' : 'attribute';
  if (last.type === 'link' || last.type === 'inputType') return 'attribute';
  return last.type;
}

/** True for a test id, an id or a name: targets strong enough to be written alone. */
function isStrong(segments: readonly Segment[]): boolean {
  const family = familyOf(segments);
  return family === 'testid' || family === 'id' || family === 'name';
}

/**
 * The `target:` entries for a step, in the order they are tried.
 * - A test id, an id or a name is written alone, unless the config says `write fallbacks: always`.
 * - Anything weaker gets up to two more text-free targets of other families, and the
 *   element's visible text as the last entry.
 * - An element with a strong target never gets a text target.
 */
export function targetsToWrite(description: Pick<ElementDescription, 'targets' | 'text'>, writeFallbacks: 'when weak' | 'always'): string[] {
  const best = description.targets[0];
  if (!best) return description.text ? [formatTarget({ segments: description.text })] : [];
  const strong = isStrong(best);
  const chosen: Segment[][] = [best];
  if (!strong || writeFallbacks === 'always') {
    const families = new Set([familyOf(best)]);
    for (const candidate of description.targets.slice(1)) {
      if (chosen.length >= 3) break;
      const family = familyOf(candidate);
      if (families.has(family)) continue;
      families.add(family);
      chosen.push(candidate);
    }
  }
  const written = chosen.map((segments) => formatTarget({ segments }));
  if (!strong && description.text) written.push(formatTarget({ segments: description.text }));
  return written;
}
