// The texts page script: small elements of the screen that have a text-free target, each with
// a hash of its text, never the text (docs/ARCHITECTURE.md, 7.14). A journey's replay compares
// them with the crawl's first visit: what differs (a reference number, a time) is left out of
// the snapshot. It runs inside the page, so it is self-contained, and it builds on the
// explorer's page script (window.__autoexploreRegion) and the core's tools.
import type { InPageTools } from '../../core/inpage/types.js';

export interface TextMark {
  /** `testid=...` or `id=...`: found by itself, with no text. */
  target: string;
  /** FNV-1a hash of the element's text, as hex. */
  hash: string;
  /** True when the text looks like a date or a time. */
  dated: boolean;
}

export function textsMain(): void {
  const host = window as unknown as {
    __autoexploreTools?: InPageTools;
    __autoexploreRegion?: () => { element: Element; region: 'overlay' | 'main' } | null;
    __autoexploreTexts?: () => TextMark[] | null;
  };

  const SHELL = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]';
  /** Longer texts are paragraphs, not values. */
  const MOST = 80;
  const SIMPLE = /^[A-Za-z0-9_-]+$/;
  const MONTHS = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
  const DATE_OR_TIME = [
    new RegExp(`\\b\\d{1,2}\\s+${MONTHS}\\.?,?\\s+\\d{2,4}\\b`, 'i'),
    new RegExp(`\\b${MONTHS}\\.?\\s+\\d{1,2},?\\s+\\d{2,4}\\b`, 'i'),
    /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/,
    /\b\d{1,2}:\d{2}(:\d{2})?\b/,
    /\d{4}\s*年\s*\d{1,2}\s*月(\s*\d{1,2}\s*日)?/,
  ];

  const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();

  function hash(text: string): string {
    let value = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value.toString(16).padStart(8, '0');
  }

  /** How many elements of the page carry each test id and each id: a target must find one. */
  function counts(tools: InPageTools): { testIds: Map<string, number>; ids: Map<string, number> } {
    const testIds = new Map<string, number>();
    const ids = new Map<string, number>();
    for (const element of Array.from(document.querySelectorAll('*'))) {
      const testId = tools.testIdOf(element);
      if (testId !== null) testIds.set(testId, (testIds.get(testId) ?? 0) + 1);
      const id = element.getAttribute('id');
      if (id !== null) ids.set(id, (ids.get(id) ?? 0) + 1);
    }
    return { testIds, ids };
  }

  function targetOf(tools: InPageTools, element: Element, known: ReturnType<typeof counts>): string | null {
    const testId = tools.testIdOf(element);
    if (testId !== null && SIMPLE.test(testId) && !tools.looksGenerated(testId) && known.testIds.get(testId) === 1) return `testid=${testId}`;
    const id = element.getAttribute('id');
    if (id !== null && SIMPLE.test(id) && !tools.looksGenerated(id) && known.ids.get(id) === 1) return `id=${id}`;
    return null;
  }

  host.__autoexploreTexts = () => {
    const tools = host.__autoexploreTools;
    const region = host.__autoexploreRegion?.();
    if (!tools || !region) return null;
    const root = region.element;
    const known = counts(tools);
    const marks: TextMark[] = [];
    const seen = new Set<string>();
    for (const element of Array.from(root.querySelectorAll('*'))) {
      if (region.region === 'main') {
        const shell = element.closest(SHELL);
        if (shell !== null && !shell.contains(root)) continue;
      }
      if (element.matches('input, textarea, select, script, style, svg, svg *')) continue;
      const text = tidy(element.textContent ?? '');
      if (text === '' || text.length > MOST || !tools.isVisible(element)) continue;
      const target = targetOf(tools, element, known);
      if (target === null || seen.has(target)) continue;
      seen.add(target);
      marks.push({ target, hash: hash(text), dated: DATE_OR_TIME.some((pattern) => pattern.test(text)) });
    }
    return marks;
  };
}
