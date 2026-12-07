// The page script behind `autoexplore probe`: it describes how a page is built and gives
// away nothing of what the page shows (docs/CLI_COMMANDS.md, section 3.3, and DECISIONS B-26).
//
// IMPORTANT: like script.ts, `probeMain` is turned into text and injected into the page. It
// must be self-contained: no imports other than types, nothing from the surrounding file.
//
// What may leave the page from here: tag names, roles, class names, attribute names, the value
// of the state attributes listed in STATE_ATTRIBUTES, and the shape of any other value.
// Never: visible text, typed values, test ids, names, ids, addresses.
import type { Kind } from '../selectors/kinds.js';
import type { InPageApi, InPageTools, ProbeElement, ProbeFacts, ProbeNode, ProbePopup, ProbeRepeated, ProbeRequest, Purpose } from './types.js';

export function probeMain(): void {
  const host = window as unknown as { __autoexplore?: InPageApi; __autoexploreTools?: InPageTools; __autoexploreProbe?: boolean };
  const api = host.__autoexplore;
  const tools = host.__autoexploreTools;
  if (!api || !tools || host.__autoexploreProbe) return;
  host.__autoexploreProbe = true;

  /** Attributes whose values are technical words, never content. Their value is shown. */
  const STATE_ATTRIBUTES = new Set([
    'type', 'aria-expanded', 'aria-haspopup', 'aria-selected', 'aria-checked', 'aria-pressed', 'aria-disabled', 'aria-invalid',
    'aria-readonly', 'aria-required', 'aria-hidden', 'aria-modal', 'aria-busy', 'aria-autocomplete',
    'inputmode', 'autocomplete', 'readonly', 'disabled', 'required', 'tabindex',
  ]);
  /** The words a state attribute may hold. Anything else is shown as a shape, to be safe. */
  const STATE_WORD = /^(true|false|mixed|menu|listbox|tree|grid|dialog|list|both|inline|none|horizontal|vertical|on|off|-?\d{1,3}|[a-z]+(-[a-z]+){0,3})$/;
  const SKIPPED_ATTRIBUTES = new Set(['class', 'style', 'role']);
  const UNKNOWN_SELECTOR =
    'input:not([type="hidden"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], [role="listbox"], [role="spinbutton"], [role="slider"], [role="textbox"], [role="searchbox"]';
  const PURPOSE: Partial<Record<Kind, Purpose>> = {
    textbox: 'type', password: 'type', otp: 'type', select: 'choose', autocomplete: 'choose', date: 'date',
    checkbox: 'check', switch: 'check', radio: 'check', upload: 'upload', row: 'any',
  };
  const OVERLAY_ATTRIBUTE = 'data-autoexplore-overlay';

  function shapeOf(value: string): string {
    if (value === '') return 'empty';
    if (tools!.looksGenerated(value) && !/^\d+$/.test(value)) return 'generated';
    if (/^\d+$/.test(value)) return `digits(${value.length})`;
    if (/^-?\d+[.,]\d+$/.test(value)) return 'number';
    if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return 'iso date';
    return `text(${value.length})`;
  }

  function nodeOf(element: Element, request: ProbeRequest): ProbeNode {
    const classes: string[] = [];
    let hiddenClasses = 0;
    for (const name of Array.from(element.classList)) {
      // Emotion's generated names change with every build and say nothing.
      if (name.startsWith('css-')) continue;
      if (name.startsWith('Mui') || request.ownClasses) classes.push(name);
      else hiddenClasses += 1;
    }
    const attributes: ProbeNode['attributes'] = [];
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (SKIPPED_ATTRIBUTES.has(name) || name === OVERLAY_ATTRIBUTE) continue;
      if (STATE_ATTRIBUTES.has(name) && STATE_WORD.test(attribute.value)) attributes.push({ name, value: attribute.value });
      else attributes.push({ name, shape: shapeOf(attribute.value) });
    }
    attributes.sort((a, b) => a.name.localeCompare(b.name));
    const role = element.getAttribute('role');
    return { tag: element.tagName.toLowerCase(), role: role !== null && STATE_WORD.test(role) ? role : null, classes, hiddenClasses, attributes };
  }

  function wrappersOf(element: Element, request: ProbeRequest): ProbeNode[] {
    const wrappers: ProbeNode[] = [];
    let node = element.parentElement;
    while (node && node !== document.body && wrappers.length < 3) {
      wrappers.push(nodeOf(node, request));
      node = node.parentElement;
    }
    return wrappers;
  }

  function targetSort(element: Element, kind: Kind | null): string {
    const description = api!.describe(element, kind === null ? 'any' : (PURPOSE[kind] ?? 'click'));
    const best = description?.targets[0];
    if (!best) return 'none';
    const first = best[0];
    const last = best[best.length - 1];
    if (!first || !last) return 'none';
    if (best.length > 1) return first.type === 'testid' ? 'position inside a test id' : 'position';
    switch (last.type) {
      case 'testid':
        return 'test id';
      case 'id':
        return 'id';
      case 'name':
        return last.withValue === undefined ? 'name' : 'attribute';
      case 'link':
      case 'inputType':
        return 'attribute';
      default:
        return 'position';
    }
  }

  function checksOf(element: Element, kind: Kind | null): string[] {
    const checks: string[] = [];
    if (kind === 'select') {
      if (element.tagName === 'SELECT') checks.push('native select');
      else {
        checks.push(`says what it opens: ${element.getAttribute('aria-haspopup') ? 'yes' : 'no'}`);
        checks.push(`value readable: ${tools!.valueOf(element) !== null ? 'yes' : 'no'}`);
      }
    }
    if (kind === 'date') {
      const input = element as HTMLInputElement;
      if ((input.getAttribute('type') ?? '').toLowerCase() === 'date') checks.push('native date input');
      else {
        checks.push(`calendar button: ${tools!.calendarButtonOf(element) ? 'found' : 'not found'}`);
        checks.push(`typing allowed: ${input.readOnly ? 'no' : 'yes'}`);
      }
    }
    if (kind === 'otp') checks.push(`boxes: ${(tools!.otpGroup(element as HTMLInputElement) ?? []).length}`);
    if (kind === 'upload') checks.push(`shown: ${tools!.isVisible(element) ? 'yes' : 'no, behind a button'}`);
    if (kind === 'card' && !element.classList.contains('MuiCardActionArea-root')) {
      const bag = element as unknown as Record<string, unknown>;
      const propsKey = Object.keys(bag).find((name) => name.startsWith('__reactProps$'));
      const props = propsKey ? (bag[propsKey] as Record<string, unknown> | null) : null;
      checks.push(props && typeof props['onClick'] === 'function' ? 'found by: click handler' : 'found by: pointer cursor');
    }
    return checks;
  }

  function describe(element: Element, kind: Kind | null, request: ProbeRequest): ProbeElement {
    const parts: ProbeElement['parts'] = [];
    if (kind === 'date') {
      const button = tools!.calendarButtonOf(element);
      if (button) parts.push({ what: 'calendar button', node: nodeOf(button, request) });
    }
    return {
      kind,
      node: nodeOf(element, request),
      wrappers: wrappersOf(element, request),
      target: targetSort(element, kind),
      enabled: tools!.isEnabled(element),
      checks: checksOf(element, kind),
      parts,
    };
  }

  function handlersReadable(): boolean {
    const sample = Array.from(document.querySelectorAll('body *')).slice(0, 400);
    return sample.some((element) => Object.keys(element).some((name) => name.startsWith('__reactProps$')));
  }

  function probe(request: ProbeRequest): ProbeFacts {
    const page = api!.facts();
    tools!.newPass();
    const elements: ProbeElement[] = [];
    const unknown: ProbeElement[] = [];
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      if (element.closest(`[${OVERLAY_ATTRIBUTE}]`)) continue;
      const kind = tools!.kindOf(element);
      if (kind !== null && kind !== 'row') {
        if (kind !== 'upload' && !tools!.isVisible(element)) continue;
        if (request.only !== null && kind !== request.only) continue;
        if (elements.length < 400) elements.push(describe(element, kind, request));
        continue;
      }
      if (kind === 'row' || request.only !== null) continue;
      if (!element.matches(UNKNOWN_SELECTOR) || !tools!.isVisible(element)) continue;
      // The later boxes of a one-time password belong to the first one.
      if (element.tagName === 'INPUT' && tools!.otpGroup(element as HTMLInputElement)) continue;
      if (element.closest('[role="listbox"]') && element.getAttribute('role') !== 'listbox') continue;
      // The days of an open calendar are known: they belong to the date field (B-35).
      if (tools!.holdsCalendar(element)) continue;
      // The hidden input Material UI keeps next to a dropdown is part of the dropdown (B-34).
      if (element.tagName === 'INPUT' && (element.matches('.MuiSelect-nativeInput') || (element.getAttribute('aria-hidden') === 'true' && element.parentElement?.querySelector('.MuiSelect-select, [role="combobox"]')))) continue;
      if (unknown.length < 60) {
        const described = describe(element, null, request);
        // A list or grid with no kind: how its items are built tells how to pick one (B-34).
        if (element.children.length > 0) described.holds = repeatedIn(element, request, 2, 2).map(({ node, count, reacting }) => ({ node, count, reacting }));
        unknown.push(described);
      }
    }
    const count = (selector: string): number => Array.from(document.querySelectorAll(selector)).filter((node) => tools!.isVisible(node)).length;
    const state = api!.state(null);
    return {
      path: location.pathname,
      page,
      handlersReadable: handlersReadable(),
      dialogs: count('[role="dialog"], [role="alertdialog"]'),
      forms: count('form, [role="form"]'),
      busy: state.busy,
      blank: api!.isBlank(),
      elements,
      unknown,
    };
  }

  // ---------------------------------------------------------------- what a click made appear

  let marked = new WeakSet<Element>();
  /** The new parts of the page that `probeNew` reported last. */
  let reported: Element[] = [];

  function probeMark(): void {
    marked = new WeakSet(Array.from(document.querySelectorAll('*')));
    reported = [];
  }

  /** True when everything `probeNew` reported last is gone again. */
  function probeClosed(): boolean {
    return reported.every((root) => !root.isConnected || !tools!.isVisible(root));
  }

  function signature(node: ProbeNode): string {
    return `${node.tag}|${node.role ?? ''}|${node.classes.join('.')}|${node.attributes.map((attribute) => attribute.name).join(',')}`;
  }

  /** Decoration that comes and goes with every click, such as Material UI's ripple. */
  function isDecoration(element: Element): boolean {
    return element.closest('.MuiTouchRipple-root') !== null || getComputedStyle(element).pointerEvents === 'none';
  }

  /**
   * What is built the same way most often inside `root`: the options of a list, the days of a
   * calendar. Groups of at least `least`, largest first, at most `most` of them.
   */
  function repeatedIn(root: Element, request: ProbeRequest, least: number, most: number): Array<ProbeRepeated & { first: Element }> {
    const groups = new Map<string, ProbeRepeated & { first: Element }>();
    for (const inner of Array.from(root.querySelectorAll('*'))) {
      if (!tools!.isVisible(inner) || isDecoration(inner)) continue;
      const reacts = tools!.reactsToClicks(inner);
      const interesting =
        reacts || inner.hasAttribute('role') || inner.matches('button, li, td, a, input, option') || inner.hasAttribute('data-value') || inner.hasAttribute('data-timestamp');
      if (!interesting) continue;
      const described = nodeOf(inner, request);
      const group = groups.get(signature(described));
      if (group) {
        group.count += 1;
        if (reacts) group.reacting += 1;
      } else groups.set(signature(described), { node: described, count: 1, reacting: reacts ? 1 : 0, first: inner });
    }
    return Array.from(groups.values())
      .filter((group) => group.count >= least)
      .sort((a, b) => b.count - a.count)
      .slice(0, most);
  }

  function probeNew(request: ProbeRequest): ProbePopup {
    const fresh = Array.from(document.querySelectorAll('body *')).filter((element) => {
      if (marked.has(element) || element.closest(`[${OVERLAY_ATTRIBUTE}]`)) return false;
      const parent = element.parentElement;
      return parent !== null && (parent === document.body || marked.has(parent)) && tools!.isVisible(element) && !isDecoration(element);
    });
    const roots: ProbePopup['roots'] = [];
    reported = fresh.slice(0, 3);
    for (const root of reported) {
      // What is built the same way most often inside it: the options of a list, the days of a calendar.
      const repeated = repeatedIn(root, request, 1, 1)[0] ?? null;

      // The way from the new part down to where its content starts.
      const path: Element[] = [];
      if (repeated) {
        for (let node = repeated.first.parentElement; node && node !== root; node = node.parentElement) path.unshift(node);
      } else {
        let node: Element = root;
        for (;;) {
          const children: Element[] = Array.from(node.children).filter((child) => tools!.isVisible(child));
          if (children.length !== 1) break;
          node = children[0] as Element;
          path.push(node);
        }
      }
      const chain = [root, ...path.slice(-5)].map((node) => nodeOf(node, request));
      roots.push({ chain, repeated: repeated ? { node: repeated.node, count: repeated.count, reacting: repeated.reacting } : null });
    }
    return { roots };
  }

  api.probe = probe;
  api.probeMark = probeMark;
  api.probeNew = probeNew;
  api.probeClosed = probeClosed;
}
