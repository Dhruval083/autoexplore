// The page script that says what the tool would write for an element: its targets, best first
// (the ladder of docs/ARCHITECTURE.md, section 6.3), a label for people, and the screen the
// page is showing. The recorder uses it now; the explorer will use the same code.
//
// IMPORTANT: like script.ts, `ladderMain` is turned into text and injected into the page. It
// must be self-contained: no imports other than types, nothing from the surrounding file.
// It builds on the helpers that script.ts leaves on `window.__autoexploreTools`.
//
// Every target offered here was tried on the page with the resolver the runner uses, and is
// kept only when it finds exactly the element. Visible text is read for two things only: the
// label, which nothing ever searches by, and the `text=` target offered as the last fallback.
import type { Position, Segment } from '../selectors/grammar.js';
import type { Container, Kind } from '../selectors/kinds.js';
import type { ElementDescription, InPageApi, InPageTools, Purpose, ScreenFacts } from './types.js';

export function ladderMain(): void {
  const host = window as unknown as { __autoexplore?: InPageApi; __autoexploreTools?: InPageTools; __autoexploreLadder?: boolean };
  const api = host.__autoexplore;
  const tools = host.__autoexploreTools;
  if (!api || !tools || host.__autoexploreLadder) return;
  host.__autoexploreLadder = true;

  const LABEL_LIMIT = 60;
  const TEXT_LIMIT = 80;
  const MAX_TEXT_FREE = 6;
  const FIELD_SELECTOR = 'input, textarea, select, button, a[href], [role="combobox"], [role="button"], [role="checkbox"], [role="radio"], [role="switch"]';
  const HEADINGS = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
  const CONTAINERS: Array<[Container, string]> = [
    ['dialog', '[role="dialog"], [role="alertdialog"]'],
    ['menu', '[role="menu"]'],
    ['form', 'form, [role="form"]'],
    ['table', 'table, [role="table"], [role="grid"]'],
    ['main', 'main, [role="main"]'],
    ['header', 'header, [role="banner"]'],
    ['nav', 'nav, [role="navigation"]'],
  ];
  /** Kinds whose own text names them. Fields show their value or nothing, so they have no text target. */
  const TEXT_KINDS: Array<Kind | null> = ['button', 'link', 'card', 'tab', 'chip', 'accordion', 'menu item'];

  // ---------------------------------------------------------------- small helpers

  function tidy(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
  }

  function shorten(text: string): string {
    const clean = tidy(text).replace(/\s*\*$/, '');
    return clean.length <= LABEL_LIMIT ? clean : `${clean.slice(0, LABEL_LIMIT - 1).trimEnd()}…`;
  }

  /** The first line a person reads on the element. */
  function firstLine(element: Element): string {
    const raw = (element as HTMLElement).innerText ?? element.textContent ?? '';
    for (const line of raw.split('\n')) {
      const clean = tidy(line);
      if (clean !== '') return clean;
    }
    return '';
  }

  function handWritten(value: string | null): value is string {
    return value !== null && value.trim() !== '' && !tools!.looksGenerated(value);
  }

  function key(segments: Segment[]): string {
    return JSON.stringify(segments);
  }

  // ---------------------------------------------------------------- labels

  function textOfIds(ids: string | null): string {
    if (!ids) return '';
    return tidy(
      ids
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .map((node) => (node ? tools!.shownText(node) : ''))
        .join(' '),
    );
  }

  /** The nearest text just before a field: a caption that nothing in the page links to it. */
  function captionBefore(element: Element): string {
    let node: Element | null = element;
    for (let depth = 0; node && depth < 5; depth += 1) {
      let sibling = node.previousElementSibling;
      while (sibling) {
        const plainText = !sibling.matches(FIELD_SELECTOR) && !sibling.querySelector(FIELD_SELECTOR) && !sibling.matches('.MuiInputAdornment-root');
        if (plainText && tools!.isVisible(sibling)) {
          const text = firstLine(sibling);
          if (text !== '') return text;
        }
        sibling = sibling.previousElementSibling;
      }
      node = node.parentElement;
      if (node && node.matches('form, main, [role="main"], [role="dialog"], body')) break;
    }
    return '';
  }

  function fieldLabel(element: Element): string {
    const labels = (element as HTMLInputElement).labels;
    if (labels && labels.length > 0) {
      const text = firstLine(labels[0] as Element);
      if (text !== '') return text;
    }
    const wrapping = element.closest('label');
    if (wrapping) {
      const text = firstLine(wrapping);
      if (text !== '') return text;
    }
    const linked = textOfIds(element.getAttribute('aria-labelledby'));
    if (linked !== '') return linked;
    const caption = captionBefore(element);
    if (caption !== '') return caption;
    for (const attribute of ['aria-label', 'placeholder', 'title']) {
      const text = tidy(element.getAttribute(attribute) ?? '');
      if (text !== '') return text;
    }
    return '';
  }

  /** The caption of a group of radios: its legend, its linked label, or the text before it. */
  function groupLabel(radio: Element): string {
    const group = radio.closest('[role="radiogroup"], fieldset');
    if (!group) return '';
    const legend = group.querySelector('legend');
    if (legend && firstLine(legend) !== '') return firstLine(legend);
    const linked = textOfIds(group.getAttribute('aria-labelledby'));
    if (linked !== '') return linked;
    const named = tidy(group.getAttribute('aria-label') ?? '');
    if (named !== '') return named;
    return captionBefore(group);
  }

  function labelOf(element: Element, kind: Kind | null, purpose: Purpose): string {
    // The boxes of a one-time password have no caption of their own, only a sentence of help
    // above them. A fixed name reads better than that sentence.
    if (kind === 'otp') return 'One-time password';
    let text = '';
    if (kind === 'radio' && purpose === 'choose') text = groupLabel(element);
    if (text === '' && TEXT_KINDS.includes(kind)) text = firstLine(element);
    if (text === '' && kind !== null && !TEXT_KINDS.includes(kind) && kind !== 'icon button' && kind !== 'row') text = fieldLabel(element);
    if (text === '') {
      for (const attribute of ['aria-label', 'title']) {
        text = tidy(element.getAttribute(attribute) ?? '');
        if (text !== '') break;
      }
    }
    if (text === '' && kind === 'row') text = firstLine(element);
    if (text !== '') return shorten(text);
    if (kind === null) return element.tagName.toLowerCase();
    const position = tools!.elementsOfKind(document.documentElement, kind).indexOf(element) + 1;
    return position > 0 ? `${kind} ${position}` : kind;
  }

  // ---------------------------------------------------------------- targets

  function testIdSegment(element: Element): Segment | null {
    const value = tools!.testIdOf(element);
    return value !== null && value.trim() !== '' ? { type: 'testid', value } : null;
  }

  /** Attribute targets found on the element itself: test id, id, name. */
  function ownSegments(element: Element): Segment[] {
    const segments: Segment[] = [];
    const testId = testIdSegment(element);
    if (testId) segments.push(testId);
    const id = element.getAttribute('id');
    if (handWritten(id)) segments.push({ type: 'id', value: id });
    const name = element.getAttribute('name');
    if (handWritten(name)) segments.push({ type: 'name', value: name });
    return segments;
  }

  function positionIn(root: Element, element: Element, kind: Kind): Position {
    const all = tools!.elementsOfKind(root, kind);
    const index = all.indexOf(element);
    if (index < 0) return undefined;
    // The last of several buttons is usually the main one, and stays last when one is added before it.
    if (kind === 'button' && all.length > 1 && index === all.length - 1) return 'last';
    return index + 1;
  }

  interface Anchor {
    segments: Segment[];
    root: Element;
  }

  function containerAnchor(ancestor: Element): Anchor | null {
    for (const [container, selector] of CONTAINERS) {
      if (!ancestor.matches(selector)) continue;
      const all = Array.from(document.querySelectorAll(selector)).filter((node) => tools!.isVisible(node));
      const index = all.indexOf(ancestor);
      if (index < 0) return null;
      // "dialog" and "menu" without a position mean the one on top.
      const onTop = (container === 'dialog' || container === 'menu') && index === all.length - 1;
      const position: Position = onTop || all.length === 1 ? undefined : index + 1;
      return { segments: [{ type: 'container', container, position }], root: ancestor };
    }
    return null;
  }

  /** Parts of the page a structural target can start from, nearest to the element first. */
  function anchorsOf(element: Element): Anchor[] {
    const anchors: Anchor[] = [];
    const add = (anchor: Anchor | null): void => {
      if (!anchor || anchors.length >= 4) return;
      if (tools!.resolveElement(anchor.segments, 'any') !== anchor.root) return;
      anchors.push(anchor);
    };
    let node = element.parentElement;
    while (node && node !== document.documentElement && anchors.length < 4) {
      const ancestor: Element = node;
      const testId = testIdSegment(ancestor);
      if (testId) add({ segments: [testId], root: ancestor });
      if (tools!.kindOf(ancestor) === 'row') {
        // A row is named inside its table: `table > row[2]`, or `testid=payees > row[2]`.
        for (const outer of anchorsOfRow(ancestor)) {
          const position = positionIn(outer.root, ancestor, 'row');
          if (position !== undefined) add({ segments: [...outer.segments, { type: 'kind', kind: 'row', position }], root: ancestor });
        }
      }
      add(containerAnchor(ancestor));
      node = ancestor.parentElement;
    }
    return anchors;
  }

  function anchorsOfRow(row: Element): Anchor[] {
    const found: Anchor[] = [];
    let node = row.parentElement;
    while (node && node !== document.documentElement && found.length < 2) {
      const testId = testIdSegment(node);
      if (testId && tools!.resolveElement([testId], 'any') === node) found.push({ segments: [testId], root: node });
      const container = containerAnchor(node);
      if (container && container.segments[0]?.type === 'container' && container.segments[0].container === 'table') {
        if (tools!.resolveElement(container.segments, 'any') === node) found.push(container);
      }
      node = node.parentElement;
    }
    return found;
  }

  function describeElement(element: Element, purpose: Purpose): ElementDescription {
    tools!.newPass();
    const kind = tools!.kindOf(element);
    const targets: Segment[][] = [];
    const seen = new Set<string>();
    const offer = (segments: Segment[]): void => {
      if (targets.length >= MAX_TEXT_FREE || seen.has(key(segments))) return;
      seen.add(key(segments));
      if (tools!.resolveElement(segments, purpose) === element) targets.push(segments);
    };

    // 1 and 2: a test id, an id or a name, on the element itself.
    for (const segment of ownSegments(element)) offer([segment]);
    // The same on the hidden input Material UI keeps next to a dropdown.
    const twin = element.parentElement?.querySelector(':scope > input.MuiSelect-nativeInput, :scope > input[type="hidden"]');
    if (twin && twin !== element) for (const segment of ownSegments(twin)) offer([segment]);
    // On the one part inside it that carries one, such as a span inside a button.
    const parts = Array.from(element.querySelectorAll('*')).filter((part) => ownSegments(part).some((segment) => segment.type !== 'name'));
    if (parts.length === 1) for (const segment of ownSegments(parts[0] as Element)) if (segment.type !== 'name') offer([segment]);
    // On a wrapper close around it.
    let wrapper = element.parentElement;
    for (let depth = 0; wrapper && depth < 3 && wrapper !== document.body; depth += 1) {
      for (const segment of ownSegments(wrapper)) if (segment.type !== 'name') offer([segment]);
      wrapper = wrapper.parentElement;
    }

    // 3: other stable attributes.
    const path = kind === 'link' && element.tagName === 'A' ? tools!.linkPath(element as HTMLAnchorElement) : null;
    if (path !== null) offer([{ type: 'link', path }]);
    if (kind === 'password') offer([{ type: 'inputType', value: 'password' }]);
    const name = element.getAttribute('name');
    const value = element.getAttribute('value');
    if ((kind === 'radio' || kind === 'checkbox') && purpose !== 'choose' && handWritten(name) && value !== null && value !== '') {
      offer([{ type: 'name', value: name, withValue: value }]);
    }

    // 5: structure. A part of the page, then the kind and its position in that part.
    for (const anchor of anchorsOf(element)) {
      if (path !== null) offer([...anchor.segments, { type: 'link', path }]);
      if (kind !== null) {
        const position = positionIn(anchor.root, element, kind);
        if (position !== undefined) offer([...anchor.segments, { type: 'kind', kind, position }]);
      }
    }
    if (kind !== null) {
      const position = positionIn(document.documentElement, element, kind);
      if (position !== undefined) offer([{ type: 'kind', kind, position }]);
    }

    // 6: the element's own text, for the kinds that have one.
    let text: Segment[] | null = null;
    if (TEXT_KINDS.includes(kind)) {
      for (const candidate of [firstLine(element), tools!.shownText(element)]) {
        if (candidate === '' || candidate.length > TEXT_LIMIT) continue;
        const segments: Segment[] = [{ type: 'text', text: candidate }];
        if (tools!.resolveElement(segments, purpose) === element) {
          text = segments;
          break;
        }
      }
    }

    const secret = kind === 'password' || (element.tagName === 'INPUT' && (element.getAttribute('type') ?? '').toLowerCase() === 'password');
    return { kind, label: labelOf(element, kind, purpose), targets, text, secret };
  }

  // ---------------------------------------------------------------- the screen

  /** The dialog on top, leaving out calendars and dropdown lists that only pop up. */
  function openDialog(): Element | null {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter((dialog) => {
      if (!tools!.isVisible(dialog)) return false;
      if (dialog.closest('.MuiPopover-root, .MuiPopper-root, [role="tooltip"]')) return false;
      // An open calendar belongs to its date field: it is not a screen of its own (B-35).
      return !tools!.holdsCalendar(dialog);
    });
    return dialogs[dialogs.length - 1] ?? null;
  }

  function headingIn(root: Element): string {
    const headings = Array.from(root.querySelectorAll(HEADINGS)).filter((heading) => tools!.isVisible(heading) && firstLine(heading) !== '');
    const main = headings.find((heading) => heading.tagName === 'H1' || heading.getAttribute('aria-level') === '1');
    const heading = main ?? headings[0];
    return heading ? firstLine(heading) : '';
  }

  function screen(): ScreenFacts {
    const path = location.pathname.replace(/\/+$/, '') === '' ? '/' : location.pathname;
    const dialog = openDialog();
    if (dialog) {
      const title = headingIn(dialog) || textOfIds(dialog.getAttribute('aria-labelledby')) || tidy(dialog.getAttribute('aria-label') ?? '');
      return { path, dialog: true, title: shorten(title) };
    }
    const root = tools!.contentRoot();
    const title = (root ? headingIn(root) : '') || tidy(document.title);
    return { path, dialog: false, title: shorten(title) };
  }

  api.describe = (target, purpose) => {
    const element = typeof target === 'number' ? api.element(target) : target;
    return element ? describeElement(element, purpose) : null;
  };
  api.screen = screen;
}
