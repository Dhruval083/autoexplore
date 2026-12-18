// The script that runs inside the page. It is the only code of the engine that touches the DOM.
//
// IMPORTANT: `inpageMain` is turned into text and injected into the page (see bridge.ts).
// It must therefore be self-contained: no imports other than types, and nothing from the
// surrounding file may be used inside it. Plain functions and closures only.
//
// Everything here recognises elements by roles, input types, attributes and `Mui*` class
// names. Visible text is read in exactly one place: the `text=` target. (ladder.ts, which
// builds on this script, reads text for two more things: the label a person sees on a step,
// and the `text=` target it offers as a last fallback.)
// Kinds are described in docs/ARCHITECTURE.md, section 6.2. Targets in section 6.3.
import type { Segment } from '../selectors/grammar.js';
import type { Kind } from '../selectors/kinds.js';
import type {
  CalendarInfo,
  ElementInfo,
  InPageApi,
  InPageOptions,
  InPageTools,
  InvalidField,
  OptionInfo,
  PageFacts,
  PickerInfo,
  PageState,
  Purpose,
  ResolveResult,
} from './types.js';

export function inpageMain(options: InPageOptions): void {
  const host = window as unknown as { __autoexplore?: InPageApi; __autoexploreTools?: InPageTools };
  if (host.__autoexplore) return;

  const OVERLAY_ATTRIBUTE = 'data-autoexplore-overlay';
  const SHELL = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]';
  const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD']);
  const CLICK_KINDS: Array<Kind | null> = ['button', 'icon button', 'link', 'card', 'tab', 'chip', 'accordion', 'menu item', 'select'];
  const FIELD_KINDS: Kind[] = ['textbox', 'password', 'otp', 'autocomplete', 'date', 'select', 'checkbox', 'switch', 'radio', 'upload'];
  const ACCEPTS: Record<Purpose, Kind[] | null> = {
    any: null,
    click: null,
    type: ['textbox', 'password', 'otp', 'autocomplete', 'date'],
    choose: ['select', 'autocomplete', 'radio'],
    check: ['checkbox', 'switch', 'radio'],
    date: ['date'],
    upload: ['upload'],
    field: FIELD_KINDS,
  };
  /** A cheap first filter per kind, so `kindOf` is not asked about every element on the page. */
  const KIND_FILTER: Partial<Record<Kind, string>> = {
    button: 'button, [role="button"], input, .MuiButton-root',
    'icon button': 'button, [role="button"]',
    // An <a> with no address counts when the app's code answers its clicks (B-61): kindOf decides.
    link: 'a, [role="link"]',
    tab: '[role="tab"]',
    chip: '.MuiChip-clickable',
    textbox: 'input, textarea',
    password: 'input',
    select: 'select, [role="combobox"], .MuiSelect-select',
    autocomplete: 'input',
    date: 'input',
    checkbox: 'input, [role="checkbox"]',
    switch: 'input, [role="switch"]',
    radio: 'input, [role="radio"]',
    otp: 'input',
    upload: 'input',
    accordion: '.MuiAccordionSummary-root, button[aria-expanded], summary',
    'menu item': '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
    row: 'tr, [role="row"]',
  };
  const CONTAINER_SELECTOR: Record<string, string> = {
    main: 'main, [role="main"]',
    form: 'form, [role="form"]',
    dialog: '[role="dialog"], [role="alertdialog"]',
    menu: '[role="menu"]',
    table: 'table, [role="table"], [role="grid"]',
    header: 'header, [role="banner"]',
    nav: 'nav, [role="navigation"]',
  };

  // ---------------------------------------------------------------- basics

  let kindCache = new WeakMap<Element, Kind | null>();
  const refs = new Map<number, Element>();
  let nextRef = 1;

  function newPass(): void {
    kindCache = new WeakMap();
    if (refs.size > 500) refs.clear();
  }

  function keep(element: Element): number {
    const ref = nextRef;
    nextRef += 1;
    refs.set(ref, element);
    return ref;
  }

  function quote(value: string): string {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }

  function isVisible(element: Element): boolean {
    if (!element.isConnected) return false;
    if (element.getClientRects().length === 0) return false;
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    const visibility = getComputedStyle(element).visibility;
    return visibility !== 'hidden' && visibility !== 'collapse';
  }

  /** The text a person sees on the element, with runs of blanks made into one space. */
  function shownText(element: Element): string {
    const text = (element as HTMLElement).innerText ?? element.textContent ?? '';
    return text.replace(/\s+/g, ' ').trim();
  }

  /** Class names without the Emotion ones, which change between builds. */
  function stableClasses(element: Element | null | undefined): string {
    if (!element) return '';
    return Array.from(element.classList)
      .filter((name) => !name.startsWith('css-'))
      .join(' ');
  }

  let reactPropsKey: string | null = null;
  let reactFiberKey: string | null = null;

  function reactProps(element: Element): Record<string, unknown> | null {
    const bag = element as unknown as Record<string, unknown>;
    if (reactPropsKey && reactPropsKey in bag) return bag[reactPropsKey] as Record<string, unknown>;
    for (const key of Object.keys(bag)) {
      if (key.startsWith('__reactProps$')) {
        reactPropsKey = key;
        return bag[key] as Record<string, unknown>;
      }
    }
    return null;
  }

  interface Fiber {
    memoizedProps?: unknown;
    return?: Fiber | null;
  }

  /** React's own record of the element: its props, and the components it was drawn by. */
  function reactFiber(element: Element): Fiber | null {
    const bag = element as unknown as Record<string, unknown>;
    if (reactFiberKey && reactFiberKey in bag) return bag[reactFiberKey] as Fiber;
    for (const key of Object.keys(bag)) {
      if (key.startsWith('__reactFiber$')) {
        reactFiberKey = key;
        return bag[key] as Fiber;
      }
    }
    return null;
  }

  /** Milliseconds for a `Date`, or for a date object of a library (dayjs, moment, Luxon). Null for anything else. */
  function millisecondsOf(value: unknown): number | null {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
    if (value === null || typeof value !== 'object') return null;
    const plain = (value as { valueOf?: () => unknown }).valueOf?.();
    // Between 1973 and 2286: a real moment, not a count or an id.
    return typeof plain === 'number' && plain > 1e11 && plain < 1e13 ? plain : null;
  }

  /**
   * The day the app's own React component for this cell was given (a `day` or `date` prop), as
   * local midnight in milliseconds, found at most five levels up. Reads no page text (B-35).
   */
  function reactDayOf(element: Element): number | null {
    let fiber = reactFiber(element);
    for (let depth = 0; fiber && depth < 5; depth += 1) {
      const props = fiber.memoizedProps;
      if (props !== null && typeof props === 'object') {
        for (const key of ['day', 'date']) {
          const time = millisecondsOf((props as Record<string, unknown>)[key]);
          if (time !== null) {
            const day = new Date(time);
            return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
          }
        }
      }
      fiber = fiber.return ?? null;
    }
    return null;
  }

  function testIdOf(element: Element): string | null {
    for (const attribute of options.testIdAttributes) {
      const value = element.getAttribute(attribute);
      if (value !== null) return value;
    }
    return null;
  }

  // ---------------------------------------------------------------- kinds

  function isTextLikeInput(input: HTMLInputElement): boolean {
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    return ['text', 'email', 'tel', 'number', 'search', 'url', 'date', ''].includes(type);
  }

  /** The widest a box for one character of a code can be, in pixels (B-34). */
  const CODE_BOX_WIDTH = 64;

  /**
   * True for a box that may hold one character of a code: `maxlength=1`, or, when the app sets
   * no maxlength, narrow and asking for a numeric keyboard. A single numeric field, such as an
   * amount or a phone number, is wide.
   */
  function isCodeBox(box: HTMLInputElement): boolean {
    if (!isTextLikeInput(box) || box.getAttribute('aria-hidden') === 'true') return false;
    if (box.maxLength === 1) return true;
    if (box.maxLength > 1) return false;
    const type = (box.getAttribute('type') ?? 'text').toLowerCase();
    const numeric = (box.getAttribute('inputmode') ?? '').toLowerCase() === 'numeric' || type === 'tel' || type === 'number';
    if (!numeric) return false;
    const width = box.getBoundingClientRect().width;
    return width > 0 && width <= CODE_BOX_WIDTH;
  }

  /** The boxes of a one-time password that this input belongs to, or null when it is a normal field. */
  function otpGroup(input: HTMLInputElement): HTMLInputElement[] | null {
    const isCode = (input.getAttribute('autocomplete') ?? '').toLowerCase() === 'one-time-code';
    if (!isCodeBox(input)) return isCode ? [input] : null;
    const oneCharacter = input.maxLength === 1;
    let node = input.parentElement;
    for (let depth = 0; node && depth < 5; depth += 1) {
      const fields = Array.from(node.querySelectorAll('input')).filter((field) => isTextLikeInput(field) && field.getAttribute('aria-hidden') !== 'true');
      if (oneCharacter) {
        const boxes = fields.filter((box) => box.maxLength === 1);
        if (boxes.length >= 3) return boxes;
      } else {
        // Without maxlength the boxes must be 4 to 8 together, with no other text field among them.
        const boxes = fields.filter(isCodeBox);
        if (boxes.length >= 4) return boxes.length <= 8 && boxes.length === fields.length ? boxes : isCode ? [input] : null;
      }
      node = node.parentElement;
    }
    return isCode ? [input] : null;
  }

  /** Material UI icons carry their name as a test id: `CalendarTodayIcon`, `EventIcon`, `DateRangeIcon`. */
  const CALENDAR_ICON = /\b(calendar|date|event|today)\b/i;
  const MONTH_NAME = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;

  /** True when the text holds a year and a month: `Immediate - 07 Dec 2026`, `07/12/2026`, `2026年12月7日`. */
  function looksLikeADate(text: string): boolean {
    if (/(19|20)\d{2}\s*年\s*\d{1,2}\s*月/.test(text)) return true;
    if (!/\b(19|20)\d{2}\b/.test(text)) return false;
    return MONTH_NAME.test(text) || /\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)\d{2}\b/.test(text) || /\b(19|20)\d{2}[/.-]\d{1,2}[/.-]\d{1,2}\b/.test(text);
  }

  /** A person cannot type into it: read-only, or it asks for no keyboard. */
  function takesNoTyping(input: HTMLInputElement): boolean {
    return input.readOnly || (input.getAttribute('inputmode') ?? '').toLowerCase() === 'none';
  }

  /**
   * The part of a field's input box that opens something: a button, or else an end adornment
   * that reacts to clicks (B-34). Null when there is none.
   */
  function openerIn(base: Element): Element | null {
    const button = base.querySelector('button, [role="button"]');
    if (button) return button;
    for (const adornment of Array.from(base.querySelectorAll('.MuiInputAdornment-root'))) {
      const parts = [adornment, ...Array.from(adornment.querySelectorAll('*'))];
      const clickable = parts.find((part) => typeof reactProps(part)?.['onClick'] === 'function');
      if (clickable) return clickable;
      if (getComputedStyle(adornment).cursor === 'pointer') return adornment;
    }
    return null;
  }

  function isDateField(input: HTMLInputElement): boolean {
    if ((input.getAttribute('type') ?? '').toLowerCase() === 'date') return true;
    const base = input.closest('.MuiInputBase-root') ?? input.parentElement;
    if (!base) return false;
    const opener = openerIn(base);
    const around = [input, base, opener, base.parentElement, base.parentElement?.parentElement];
    const named = around.some((node) => {
      if (!node) return false;
      if (/(date|calendar|picker)/i.test(stableClasses(node))) return true;
      return /(date|calendar)/i.test(node.getAttribute('data-uds-component') ?? '');
    });
    if (opener?.matches('button, [role="button"]') && named) return true;
    // A field a person cannot type into, which opens something when clicked: a date field when
    // its name, its icon or the date it holds says so. Its value is the app's own, never typed.
    if (!takesNoTyping(input)) return false;
    if (named) return true;
    // Material UI's input box itself always reacts to clicks (it focuses the input), so it is not asked.
    if (!opener && !reactsToClicks(input)) return false;
    const icons = Array.from(base.querySelectorAll('svg[data-testid], [data-testid] > svg')).map((icon) => icon.getAttribute('data-testid') ?? icon.parentElement?.getAttribute('data-testid') ?? '');
    // `CalendarTodayIcon` is read as the words "Calendar Today Icon", so `UpdateIcon` is not a date.
    return icons.some((name) => CALENDAR_ICON.test(name.replace(/([a-z])([A-Z])/g, '$1 $2'))) || looksLikeADate(input.value);
  }

  function holdsOnlyAnIcon(element: Element): boolean {
    if (!element.querySelector('svg, img, .MuiIcon-root, .MuiSvgIcon-root')) return false;
    return shownText(element) === '';
  }

  function isDataRow(element: Element): boolean {
    if (element.closest('thead')) return false;
    if (element.querySelector(':scope > [role="columnheader"]')) return false;
    const cells = Array.from(element.children);
    return cells.length > 0 && !cells.every((cell) => cell.tagName === 'TH');
  }

  const NEVER_A_CARD = new Set(['HTML', 'BODY', 'A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'OPTION', 'FORM', 'SVG', 'PATH']);
  const INSIDE_SOMETHING_CLICKABLE =
    'button, a[href], label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="combobox"], .MuiSelect-select';
  const MUI_PLUMBING = /(^|\s)Mui(InputBase|OutlinedInput|FilledInput|Input|Autocomplete|Dialog|Modal|Popover|Popper|Backdrop|Snackbar|Tooltip|FormControl|TextField|Pickers|TouchRipple|Tabs|Menu|List)-/;

  /** True when React holds a click handler for the element, or it shows a pointer cursor of its own. */
  function reactsToClicks(element: Element): boolean {
    const props = reactProps(element);
    if (props !== null && typeof props['onClick'] === 'function') return true;
    if (getComputedStyle(element).cursor !== 'pointer') return false;
    const parent = element.parentElement;
    return !(parent && getComputedStyle(parent).cursor === 'pointer');
  }

  /** A thing a person can click that is none of the standard controls: usually a card. */
  function isCard(element: Element): boolean {
    if (NEVER_A_CARD.has(element.tagName.toUpperCase())) return false;
    const role = element.getAttribute('role');
    if (role === 'presentation' || role === 'none' || role === 'dialog' || role === 'listbox' || role === 'menu') return false;
    if (element.closest(INSIDE_SOMETHING_CLICKABLE)) return false;
    if (MUI_PLUMBING.test(stableClasses(element))) return false;
    if (element.hasAttribute(OVERLAY_ATTRIBUTE)) return false;
    // A clickable part of a field's input box, such as a calendar icon, belongs to the field (B-34).
    if (element.closest('.MuiInputBase-root, .MuiInputAdornment-root')) return false;
    if (!reactsToClicks(element)) return false;
    // A wrapper that only passes the click on to the field inside it is not a card.
    return !element.querySelector('input:not([type="hidden"]), textarea, select');
  }

  function computeKind(element: Element): Kind | null {
    const tag = element.tagName.toUpperCase();
    if (SKIPPED_TAGS.has(tag)) return null;
    const role = element.getAttribute('role');
    const classes = element.classList;

    if (tag === 'INPUT') {
      const input = element as HTMLInputElement;
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (type === 'hidden' || type === 'range' || type === 'color') return null;
      if (type === 'file') return 'upload';
      if (type === 'checkbox') return role === 'switch' || input.closest('.MuiSwitch-root') ? 'switch' : 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'password') return 'password';
      if (type === 'submit' || type === 'button' || type === 'reset' || type === 'image') return 'button';
      if (input.getAttribute('aria-hidden') === 'true') return null;
      if (!isTextLikeInput(input)) return null;
      const group = otpGroup(input);
      if (group) return group[0] === input ? 'otp' : null;
      if (input.closest('.MuiAutocomplete-root') || (role === 'combobox' && input.hasAttribute('aria-autocomplete'))) return 'autocomplete';
      if (isDateField(input)) return 'date';
      return 'textbox';
    }
    if (tag === 'TEXTAREA') return element.getAttribute('aria-hidden') === 'true' ? null : 'textbox';
    if (tag === 'SELECT') return 'select';
    if (classes.contains('MuiSelect-select') || role === 'combobox') return 'select';
    if (role === 'tab') return 'tab';
    if (role === 'menuitem' || role === 'menuitemradio' || role === 'menuitemcheckbox') return 'menu item';
    if (role === 'option') return null;
    if (role === 'switch') return 'switch';
    if (role === 'checkbox') return 'checkbox';
    if (role === 'radio') return 'radio';
    if (classes.contains('MuiAccordionSummary-root') || tag === 'SUMMARY') return 'accordion';
    if (classes.contains('MuiChip-clickable')) return 'chip';
    if (classes.contains('MuiCardActionArea-root')) return 'card';
    if ((tag === 'A' && element.hasAttribute('href')) || role === 'link') return 'link';
    if (tag === 'BUTTON' || role === 'button' || classes.contains('MuiButton-root')) {
      if (tag === 'BUTTON' && element.hasAttribute('aria-expanded') && !element.hasAttribute('aria-haspopup')) return 'accordion';
      if (classes.contains('MuiIconButton-root') || holdsOnlyAnIcon(element)) return 'icon button';
      return 'button';
    }
    // An <a> with no address that the app's own code answers, such as a document title whose
    // click opens a PDF in a new tab (B-61). One that only styles some text is no link.
    if (tag === 'A' && reactsToClicks(element)) return 'link';
    if (tag === 'TR' || role === 'row') return isDataRow(element) ? 'row' : null;
    return isCard(element) ? 'card' : null;
  }

  function kindOf(element: Element): Kind | null {
    const known = kindCache.get(element);
    if (known !== undefined) return known;
    const kind = computeKind(element);
    kindCache.set(element, kind);
    return kind;
  }

  /** Elements of one kind inside a scope, in page order. Hidden ones are left out, except file inputs. */
  function elementsOfKind(scope: Element, kind: Kind): Element[] {
    const candidates = Array.from(scope.querySelectorAll(KIND_FILTER[kind] ?? '*'));
    return candidates.filter((element) => kindOf(element) === kind && (kind === 'upload' || isVisible(element)));
  }

  // ---------------------------------------------------------------- finding

  interface Found {
    elements: Element[];
    /** True when a position such as [2] was given, so one element was already picked. */
    positioned: boolean;
    problem?: string;
  }

  function atPosition(elements: Element[], position: number | 'last' | undefined): Found {
    if (position === undefined) return { elements, positioned: false };
    const index = position === 'last' ? elements.length - 1 : position - 1;
    const element = elements[index];
    return { elements: element ? [element] : [], positioned: true };
  }

  function linkPath(anchor: HTMLAnchorElement): string | null {
    // With no address, `anchor.href` is empty and would read as the page's own address (B-61).
    if (!anchor.hasAttribute('href')) return null;
    let url: URL;
    try {
      url = new URL(anchor.href, location.href);
    } catch {
      return null;
    }
    if (url.origin !== location.origin) return null;
    return url.pathname.replace(/\/+$/, '') || '/';
  }

  function innermost(elements: Element[]): Element[] {
    return elements.filter((element) => !elements.some((other) => other !== element && element.contains(other)));
  }

  function findByText(scope: Element, text: string): Element[] {
    const holders = Array.from(scope.querySelectorAll('*')).filter((element) => {
      if (SKIPPED_TAGS.has(element.tagName.toUpperCase())) return false;
      if (!(element.textContent ?? '').includes(text.slice(0, 1))) return false;
      return isVisible(element) && shownText(element) === text;
    });
    const withKind = holders.filter((element) => kindOf(element) !== null && kindOf(element) !== 'row');
    return innermost(withKind.length > 0 ? withKind : holders);
  }

  function findSegment(segment: Segment, scope: Element): Found {
    switch (segment.type) {
      case 'testid': {
        const selector = options.testIdAttributes.map((attribute) => `[${attribute}=${quote(segment.value)}]`).join(', ');
        return { elements: Array.from(scope.querySelectorAll(selector)), positioned: false };
      }
      case 'id':
        return { elements: Array.from(scope.querySelectorAll(`[id=${quote(segment.value)}]`)), positioned: false };
      case 'name': {
        const withValue = segment.withValue === undefined ? '' : `[value=${quote(segment.withValue)}]`;
        const elements = Array.from(scope.querySelectorAll(`[name=${quote(segment.value)}]${withValue}`));
        const shown = elements.filter(isVisible);
        // The radios of one group share a name: the group counts as one element.
        if (shown.length > 1 && shown.every((element) => kindOf(element) === 'radio')) return { elements: shown.slice(0, 1), positioned: false };
        return { elements, positioned: false };
      }
      case 'link': {
        const wanted = segment.path.split('?')[0]?.replace(/\/+$/, '') || '/';
        const anchors = Array.from(scope.querySelectorAll('a[href]')) as HTMLAnchorElement[];
        return { elements: anchors.filter((anchor) => linkPath(anchor) === wanted), positioned: false };
      }
      case 'inputType':
        return { elements: Array.from(scope.querySelectorAll(`input[type=${quote(segment.value)}]`)), positioned: false };
      case 'kind':
        return atPosition(elementsOfKind(scope, segment.kind), segment.position);
      case 'container': {
        let elements = Array.from(scope.querySelectorAll(CONTAINER_SELECTOR[segment.container] ?? segment.container)).filter(isVisible);
        if (segment.container === 'dialog' && elements.length === 0) {
          elements = Array.from(scope.querySelectorAll('.MuiModal-root:not(.MuiPopover-root)')).filter(isVisible);
        }
        // "The open dialog" and "the open menu" mean the one on top, which is the last one in the page.
        if (segment.position === undefined && (segment.container === 'dialog' || segment.container === 'menu')) {
          return { elements: elements.slice(-1), positioned: true };
        }
        return atPosition(elements, segment.position);
      }
      case 'text':
        return { elements: findByText(scope, segment.text), positioned: false };
      case 'css':
        try {
          return { elements: Array.from(scope.querySelectorAll(segment.selector)), positioned: false };
        } catch {
          return { elements: [], positioned: false, problem: `"${segment.selector}" is not a valid CSS selector` };
        }
    }
  }

  type Walk = { ok: true; element: Element } | { ok: false; result: ResolveResult };

  /** Follows a target part by part. Each part must lead to exactly one element. */
  function walk(segments: Segment[]): Walk {
    let scope: Element = document.documentElement;
    for (let at = 0; at < segments.length; at += 1) {
      const segment = segments[at];
      if (!segment) break;
      const found = findSegment(segment, scope);
      if (found.problem) return { ok: false, result: { status: 'invalid', message: found.problem } };
      const shown = found.elements.filter(isVisible);
      // Something visible wins. A hidden element is used only when it is the only match,
      // which is how a hidden file input is reached.
      const pool = shown.length > 0 ? shown : found.elements;
      if (pool.length !== 1) return { ok: false, result: { status: pool.length === 0 ? 'none' : 'many', at, count: pool.length } };
      scope = pool[0] as Element;
    }
    return { ok: true, element: scope };
  }

  function closestOfKinds(element: Element | null, kinds: Array<Kind | null>): Element | null {
    let node = element;
    while (node && node !== document.body && node !== document.documentElement) {
      if (kinds.includes(kindOf(node))) return node;
      node = node.parentElement;
    }
    return null;
  }

  /** Corrects a target that landed next to the element the step means. */
  function refine(element: Element, purpose: Purpose): Element | null {
    if (purpose === 'any') return element;
    const kind = kindOf(element);
    if (purpose === 'click') {
      if (kind !== null && kind !== 'row') return element;
      return closestOfKinds(element.parentElement, CLICK_KINDS) ?? element;
    }
    const accepted = ACCEPTS[purpose] ?? [];
    if (kind !== null && accepted.includes(kind)) return element;
    // Material UI keeps the value of a dropdown in a hidden input next to the visible part.
    if (element.tagName === 'INPUT' && element.parentElement) {
      const sibling = Array.from(element.parentElement.children).find((child) => {
        const childKind = kindOf(child);
        return child !== element && childKind !== null && accepted.includes(childKind) && isVisible(child);
      });
      if (sibling) return sibling;
    }
    const inside = Array.from(element.querySelectorAll('*')).filter((child) => {
      const childKind = kindOf(child);
      return childKind !== null && accepted.includes(childKind) && (childKind === 'upload' || isVisible(child));
    });
    if (inside.length === 1) return inside[0] as Element;
    if (inside.length > 1 && inside.every((child) => kindOf(child) === 'radio')) return inside[0] as Element;
    return closestOfKinds(element.parentElement, accepted);
  }

  // ---------------------------------------------------------------- facts about one element

  function isEnabled(element: Element): boolean {
    if ((element as HTMLButtonElement).disabled === true) return false;
    if (element.closest('fieldset[disabled], [inert]')) return false;
    if (element.closest('[aria-disabled="true"]')) return false;
    return !element.classList.contains('Mui-disabled');
  }

  function isChecked(element: Element): boolean {
    if ((element as HTMLInputElement).checked === true) return true;
    if (element.getAttribute('aria-checked') === 'true' || element.getAttribute('aria-pressed') === 'true') return true;
    return element.classList.contains('Mui-checked');
  }

  function valueOf(element: Element): string | null {
    const tag = element.tagName.toUpperCase();
    if (tag === 'INPUT') {
      const input = element as HTMLInputElement;
      const group = otpGroup(input);
      if (group && group.length > 1) return group.map((box) => box.value).join('');
      return input.value;
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') return (element as HTMLTextAreaElement).value;
    const hidden = element.parentElement?.querySelector('input.MuiSelect-nativeInput, input[type="hidden"]') as HTMLInputElement | null;
    if (hidden) return hidden.value;
    return element.getAttribute('data-value');
  }

  function isInvalid(element: Element): boolean {
    if (element.getAttribute('aria-invalid') === 'true') return true;
    const base = element.closest('.MuiInputBase-root');
    if (base?.classList.contains('Mui-error')) return true;
    const control = element.closest('.MuiFormControl-root');
    return Boolean(control?.querySelector('.Mui-error'));
  }

  function infoOf(element: Element): ElementInfo {
    return {
      kind: kindOf(element),
      tag: element.tagName.toLowerCase(),
      inputType: element.tagName === 'INPUT' ? ((element.getAttribute('type') ?? 'text').toLowerCase()) : null,
      visible: isVisible(element),
      enabled: isEnabled(element),
      checked: isChecked(element),
      value: valueOf(element),
      invalid: isInvalid(element),
    };
  }

  /** The same patterns as GENERATED_ID_PATTERNS in core/text.ts (a unit test keeps them in step). */
  function looksGenerated(value: string): boolean {
    return [/^:[rR][0-9a-zA-Z]*:/, /^«[rR][0-9a-zA-Z]*»/, /^_[rR]_[0-9a-zA-Z]*_/, /^mui-\d+/, /^\d+$/, /[0-9a-f]{8}-[0-9a-f]{4}/].some((pattern) => pattern.test(value));
  }

  /** A text-free way to point at an element, for failure reports. */
  function describe(element: Element): string {
    const testId = testIdOf(element);
    if (testId) return `testid=${testId}`;
    const name = element.getAttribute('name');
    if (name && !looksGenerated(name)) return `name=${name}`;
    const id = element.getAttribute('id');
    if (id && !looksGenerated(id)) return `id=${id}`;
    const kind = kindOf(element);
    if (!kind) return element.tagName.toLowerCase();
    const position = elementsOfKind(document.documentElement, kind).indexOf(element) + 1;
    return position > 0 ? `${kind}[${position}]` : kind;
  }

  // ---------------------------------------------------------------- why a target found nothing

  function distance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      let diagonal = row[0] ?? 0;
      row[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const above = row[j] ?? 0;
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(above + 1, (row[j - 1] ?? 0) + 1, diagonal + cost);
        diagonal = above;
      }
    }
    return row[b.length] ?? 0;
  }

  function nearest(wanted: string, present: string[]): string[] {
    const unique = Array.from(new Set(present.filter((value) => value.length > 0)));
    return unique
      .map((value) => ({ value, far: distance(wanted.toLowerCase(), value.toLowerCase()) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, 3)
      .map((entry) => entry.value);
  }

  function explain(segments: Segment[], at: number): string {
    newPass();
    const segment = segments[at];
    if (!segment) return '';
    let scope: Element = document.documentElement;
    if (at > 0) {
      const before = walk(segments.slice(0, at));
      if (before.ok) scope = before.element;
    }
    const where = at > 0 ? 'inside that part of the page' : 'on this page';
    const found = findSegment(segment, scope);
    const shown = found.elements.filter(isVisible);
    if (shown.length > 1) return `${shown.length} elements match ${where}, and a target must match exactly one.`;
    switch (segment.type) {
      case 'testid': {
        const present = Array.from(scope.querySelectorAll('*'))
          .filter(isVisible)
          .map((element) => testIdOf(element) ?? '');
        const close = nearest(segment.value, present);
        return close.length > 0 ? `No such test id ${where}. Closest test ids here: ${close.join(', ')}.` : `No element ${where} has a test id.`;
      }
      case 'id': {
        const present = Array.from(scope.querySelectorAll('[id]'))
          .filter(isVisible)
          .map((element) => element.id)
          .filter((value) => !looksGenerated(value));
        const close = nearest(segment.value, present);
        return close.length > 0 ? `No such id ${where}. Closest ids here: ${close.join(', ')}.` : `No such id ${where}.`;
      }
      case 'name': {
        const present = Array.from(scope.querySelectorAll('[name]')).map((element) => element.getAttribute('name') ?? '');
        const close = nearest(segment.value, present);
        return close.length > 0 ? `No such field name ${where}. Names here: ${close.join(', ')}.` : `No field ${where} has a name.`;
      }
      case 'link': {
        const paths = (Array.from(scope.querySelectorAll('a[href]')) as HTMLAnchorElement[])
          .filter(isVisible)
          .map((anchor) => linkPath(anchor) ?? '');
        const close = nearest(segment.path, paths);
        return close.length > 0 ? `No link to that address ${where}. Links here go to: ${close.join(', ')}.` : `There is no link ${where}.`;
      }
      case 'kind': {
        const total = elementsOfKind(scope, segment.kind).length;
        return `There ${total === 1 ? 'is 1' : `are ${total}`} of kind "${segment.kind}" ${where}.`;
      }
      case 'container':
        return `There is no "${segment.container}" ${where}.`;
      case 'text':
        return `No element ${where} shows exactly this text.`;
      case 'inputType':
        return `There is no password field ${where}.`;
      case 'css':
        return `The selector matches nothing ${where}.`;
    }
  }

  // ---------------------------------------------------------------- page state: quiet, busy, changed, blank

  let lastChange = performance.now();

  function isOwnOrNoise(record: MutationRecord): boolean {
    const target = record.target as Element;
    const element = target.nodeType === 1 ? target : target.parentElement;
    if (!element) return false;
    // The ripple drawn inside a clicked button fades for half a second and means nothing.
    if (element.closest(`.MuiTouchRipple-root, [${OVERLAY_ATTRIBUTE}]`)) return true;
    if (record.type !== 'childList') return false;
    const nodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
    return nodes.length > 0 && nodes.every((node) => node.nodeType === 1 && (node as Element).hasAttribute(OVERLAY_ATTRIBUTE));
  }

  const observer = new MutationObserver((records) => {
    if (records.some((record) => !isOwnOrNoise(record))) lastChange = performance.now();
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  function isBusy(): boolean {
    const standard = Array.from(document.querySelectorAll('[role="progressbar"]:not([aria-valuenow]), .MuiSkeleton-root, [aria-busy="true"]'));
    if (standard.some(isVisible)) return true;
    return options.busyIndicators.some((segments) => count(segments) > 0);
  }

  function count(segments: Segment[]): number {
    let scopes: Element[] = [document.documentElement];
    for (const segment of segments) {
      const next: Element[] = [];
      for (const scope of scopes) next.push(...findSegment(segment, scope).elements.filter(isVisible));
      scopes = next;
      if (scopes.length === 0) return 0;
    }
    return scopes.length;
  }

  /** The part of the page that belongs to the current screen: `main` when the app has one, the whole body otherwise. */
  function contentRoot(): Element | null {
    return document.querySelector('main, [role="main"]') ?? document.body;
  }

  function isShell(element: Element): boolean {
    return element.matches(SHELL);
  }

  /** A text-free outline of the content: tag, role, type and test id or name of every element. */
  function outline(): string {
    const root = contentRoot();
    if (!root) return '';
    const parts: string[] = [];
    const visit = (element: Element): void => {
      if (parts.length > 3000) return;
      const tag = element.tagName.toUpperCase();
      if (SKIPPED_TAGS.has(tag) || element.hasAttribute(OVERLAY_ATTRIBUTE)) return;
      if (element !== root && isShell(element)) return;
      if (element.classList.contains('MuiTouchRipple-root') || element.getAttribute('role') === 'tooltip') return;
      parts.push(`${tag}.${element.getAttribute('role') ?? ''}.${element.getAttribute('type') ?? ''}.${testIdOf(element) ?? element.getAttribute('name') ?? ''}`);
      for (const child of Array.from(element.children)) visit(child);
    };
    visit(root);
    let hash = 2166136261;
    const joined = parts.join('|');
    for (let index = 0; index < joined.length; index += 1) {
      hash ^= joined.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return `${parts.length}:${hash >>> 0}`;
  }

  function openDialogs(): number {
    return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter(isVisible).length;
  }

  let currentMark: { id: string; outline: string; nodes: Element[]; dialogs: number } | null = null;

  function mark(): string {
    const root = contentRoot();
    const nodes = root ? Array.from(root.children).filter((child) => !isShell(child)) : [];
    currentMark = { id: Math.random().toString(36).slice(2), outline: outline(), nodes, dialogs: openDialogs() };
    return currentMark.id;
  }

  function hasChanged(markId: string | null): boolean {
    // A different mark, or none, means the document was loaded anew since the mark was made.
    if (markId === null || !currentMark || currentMark.id !== markId) return true;
    if (currentMark.nodes.some((node) => !node.isConnected)) return true;
    if (openDialogs() > currentMark.dialogs) return true;
    return outline() !== currentMark.outline;
  }

  function state(markId: string | null): PageState {
    return {
      quietMs: performance.now() - lastChange,
      busy: isBusy(),
      changed: hasChanged(markId),
      loaded: document.readyState === 'complete',
      path: location.pathname,
    };
  }

  /** True when nothing of the current screen is shown: no visible text and no visible control or picture outside the shell. */
  function isBlank(): boolean {
    if (!document.body) return true;
    const shows = (element: Element): boolean => {
      const tag = element.tagName.toUpperCase();
      if (SKIPPED_TAGS.has(tag) || element.hasAttribute(OVERLAY_ATTRIBUTE)) return false;
      if (isShell(element)) return false;
      if (['IMG', 'SVG', 'CANVAS', 'VIDEO', 'IFRAME', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(tag) && isVisible(element)) return true;
      for (const node of Array.from(element.childNodes)) {
        if (node.nodeType === 3 && (node.textContent ?? '').trim() !== '' && isVisible(element)) return true;
        if (node.nodeType === 1 && shows(node as Element)) return true;
      }
      return false;
    };
    return !shows(document.body);
  }

  function invalidFields(): InvalidField[] {
    newPass();
    const fields: InvalidField[] = [];
    for (const element of Array.from(document.querySelectorAll('input, textarea, select, [role="combobox"], .MuiSelect-select'))) {
      const kind = kindOf(element);
      if (kind === null || !FIELD_KINDS.includes(kind)) continue;
      if (!isVisible(element) || !isInvalid(element)) continue;
      fields.push({ target: describe(element), kind });
      if (fields.length >= 20) break;
    }
    return fields;
  }

  // ---------------------------------------------------------------- parts of components, for the adapters

  function otpBoxes(ref: number): number[] {
    const element = refs.get(ref);
    if (!element || element.tagName !== 'INPUT') return [];
    return (otpGroup(element as HTMLInputElement) ?? [element as HTMLInputElement]).map(keep);
  }

  function optionInfo(option: Element): OptionInfo {
    return {
      ref: keep(option),
      value: option.getAttribute('data-value') ?? option.getAttribute('value'),
      // A group heading has the role of an option in a Material UI dropdown, but cannot be picked (B-34).
      enabled: isEnabled(option) && option.getAttribute('aria-readonly') !== 'true' && !option.classList.contains('MuiListSubheader-root'),
      selected: option.getAttribute('aria-selected') === 'true' || isChecked(option),
    };
  }

  /** The options of the list that a dropdown or autocomplete has open. Null when no list is open. */
  function listboxOptions(ref: number): OptionInfo[] | null {
    const element = refs.get(ref);
    if (!element) return null;
    let list: Element | null = null;
    for (const attribute of ['aria-controls', 'aria-owns']) {
      const id = element.getAttribute(attribute);
      const linked = id ? document.getElementById(id) : null;
      if (linked && isVisible(linked)) list = linked.matches('[role="listbox"]') ? linked : (linked.querySelector('[role="listbox"]') ?? linked);
    }
    if (!list) {
      const open = Array.from(document.querySelectorAll('[role="listbox"]')).filter(isVisible);
      list = open[open.length - 1] ?? null;
    }
    if (!list) return null;
    return Array.from(list.querySelectorAll('[role="option"]')).filter(isVisible).map(optionInfo);
  }

  function radioGroup(ref: number): OptionInfo[] {
    const element = refs.get(ref);
    if (!element) return [];
    const group = element.closest('[role="radiogroup"]');
    const name = element.getAttribute('name');
    let radios: Element[];
    if (name) {
      const scope = element.closest('form') ?? document;
      radios = Array.from(scope.querySelectorAll(`input[type="radio"][name=${quote(name)}]`));
    } else {
      radios = Array.from((group ?? element.parentElement ?? document).querySelectorAll('input[type="radio"], [role="radio"]'));
    }
    return radios.filter(isVisible).map(optionInfo);
  }

  /** What opens a date field's calendar: its button or clickable adornment, else the field itself when it takes no typing. */
  function calendarButtonOf(field: Element): Element | null {
    const base = field.closest('.MuiInputBase-root') ?? field.parentElement;
    const opener = base ? openerIn(base) : null;
    if (opener) return opener;
    return field.tagName === 'INPUT' && takesNoTyping(field as HTMLInputElement) ? field : null;
  }

  function calendarButton(ref: number): number | null {
    const element = refs.get(ref);
    if (!element) return null;
    const button = calendarButtonOf(element);
    return button ? keep(button) : null;
  }

  /** Cells that may be the days of a calendar whose days carry no `data-timestamp` (B-35). */
  const DAY_CELL = '[role="listbox"] [role="option"], [role="grid"] [role="gridcell"], [role="grid"] button';
  const POPUP = '[role="dialog"], [role="alertdialog"], .MuiPopover-root, .MuiPopper-root';
  /** The most days a calendar shows at once: six weeks. */
  const CALENDAR_DAYS = 42;

  /**
   * The visible days of an open calendar inside `scope`, each with the day it stands for (local
   * midnight, ms), in page order. Empty when no calendar is open there. A day is a cell with
   * `data-timestamp`, or else a cell inside a popup whose React component was given a date.
   * Cells that share a date got it from a component around them, not their own, and are left
   * out. At least 7 must be left, all within six weeks (B-35).
   */
  function calendarCells(scope: ParentNode = document): Array<{ cell: Element; time: number }> {
    const stamped = Array.from(scope.querySelectorAll('[data-timestamp]')).filter(isVisible);
    if (stamped.length > 0) {
      return stamped
        .map((cell) => {
          const raw = Number(cell.getAttribute('data-timestamp'));
          return { cell, time: raw < 100_000_000_000 ? raw * 1000 : raw };
        })
        .filter((day) => Number.isFinite(day.time));
    }
    const dated: Array<{ cell: Element; time: number }> = [];
    for (const cell of Array.from(scope.querySelectorAll(DAY_CELL))) {
      if (!cell.closest(POPUP) || !isVisible(cell)) continue;
      const time = reactDayOf(cell);
      if (time !== null) dated.push({ cell, time });
    }
    const counts = new Map<number, number>();
    for (const day of dated) counts.set(day.time, (counts.get(day.time) ?? 0) + 1);
    const days = dated.filter((day) => counts.get(day.time) === 1);
    if (days.length < 7) return [];
    const times = days.map((day) => day.time);
    const span = (Math.max(...times) - Math.min(...times)) / 86_400_000;
    return span < CALENDAR_DAYS ? days : [];
  }

  /** The day this element is, or is inside, in the open calendar, with the day it stands for. */
  function dayCellOf(element: Element): { cell: Element; time: number } | null {
    const days = calendarCells();
    return days.find((day) => day.cell === element || day.cell.contains(element)) ?? null;
  }

  /** True when the element holds an open calendar: then it is part of a field, not a dialog of its own. */
  function holdsCalendar(element: Element): boolean {
    return calendarCells(element).length > 0;
  }

  function calendar(): CalendarInfo | null {
    const found = calendarCells();
    const first = found[0]?.cell;
    if (!first) return null;
    const popup = first.closest(POPUP) ?? first.parentElement?.parentElement ?? document.body;
    const days = found.map((day) => ({ ref: keep(day.cell), time: day.time, enabled: isEnabled(day.cell) }));
    const cells = new Set(found.map((day) => day.cell));
    // The buttons above the day grid move between months: the last one goes forward, the one before it goes back.
    // An arrow may be an icon that only reacts to clicks, not a button (B-35).
    const clickable = Array.from(popup.querySelectorAll('*')).filter((element) => {
      if (cells.has(element) || element.hasAttribute('data-timestamp') || !isVisible(element)) return false;
      if (!(element.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      if (element.matches('button, [role="button"]')) return true;
      const icon = element.matches('svg') || holdsOnlyAnIcon(element);
      return icon && shownText(element) === '' && typeof reactProps(element)?.['onClick'] === 'function';
    });
    const movers = clickable.filter((element) => !clickable.some((other) => other !== element && other.contains(element)));
    const next = movers[movers.length - 1];
    const previous = movers[movers.length - 2];
    return { days, next: next ? keep(next) : null, previous: previous ? keep(previous) : null };
  }

  function fileInput(ref: number): number | null {
    const element = refs.get(ref);
    if (!element) return null;
    if (element.matches('input[type="file"]')) return ref;
    const inside = element.querySelector('input[type="file"]');
    if (inside) return keep(inside);
    const label = element.closest('label');
    const forId = label?.getAttribute('for');
    const linked = forId ? document.getElementById(forId) : label?.querySelector('input[type="file"]');
    if (linked?.matches('input[type="file"]')) return keep(linked);
    const nearby = element.parentElement?.querySelector('input[type="file"]');
    return nearby ? keep(nearby) : null;
  }

  // ---------------------------------------------------------------- boxes that scroll (B-55)

  /** Dropdown lists, menus and tooltips that pop up: scrolling them is never a step. */
  const POPPED = '.MuiPopover-root, .MuiPopper-root, [role="listbox"], [role="menu"], [role="tooltip"]';

  /** True when the element scrolls its own content up and down: its content is taller, and its overflow scrolls. */
  function scrollsItself(element: Element): boolean {
    if (element === document.documentElement || element === document.body) return false;
    if (element.scrollHeight - element.clientHeight <= 1) return false;
    const overflow = getComputedStyle(element).overflowY;
    return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay';
  }

  /** The page's own scroller, when the page is taller than the window and no open dialog holds it still. */
  function pageScroller(): Element | null {
    const page = document.scrollingElement ?? document.documentElement;
    if (page.scrollHeight - page.clientHeight <= 1) return null;
    const held = [document.documentElement, document.body].some((element) => {
      const overflow = getComputedStyle(element).overflowY;
      return overflow === 'hidden' || overflow === 'clip';
    });
    return held ? null : page;
  }

  /** True when the box shows the end of its content. */
  function atEnd(box: Element): boolean {
    return box.scrollHeight - box.clientHeight - box.scrollTop <= 1;
  }

  /** The box that scrolls this element: the element itself when it scrolls, else the nearest one around it, else the page. */
  function scrollBoxOf(element: Element): Element | null {
    for (let node: Element | null = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (scrollsItself(node)) return node;
    }
    return pageScroller();
  }

  /** The open dialog on top, leaving out the popups of dropdowns and calendars. */
  function topDialog(): Element | null {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).filter(
      (dialog) => isVisible(dialog) && !dialog.closest('.MuiPopover-root, .MuiPopper-root'),
    );
    return dialogs[dialogs.length - 1] ?? null;
  }

  /**
   * The boxes `scroll to the bottom` works on. For an element: the box that scrolls it. For none:
   * every box of the screen (in the open dialog when there is one, otherwise outside the
   * header, menu and footer), and the page too when `pageToo` and no dialog is open.
   */
  function boxesFor(ref: number | null, pageToo: boolean): Element[] {
    if (ref !== null) {
      const element = refs.get(ref);
      const box = element?.isConnected ? scrollBoxOf(element) : null;
      return box ? [box] : [];
    }
    const dialog = topDialog();
    const scope = dialog ?? document.body;
    const boxes = [scope, ...Array.from(scope.querySelectorAll('*'))].filter(
      (element) => scrollsItself(element) && isVisible(element) && !element.closest(POPPED) && (dialog !== null || !element.closest(SHELL)),
    );
    const page = dialog === null && pageToo ? pageScroller() : null;
    return page ? [...boxes, page] : boxes;
  }

  /** How many of those boxes are not scrolled to their end. */
  function unread(ref: number | null, pageToo: boolean): number {
    return boxesFor(ref, pageToo).filter((box) => !atEnd(box)).length;
  }

  /** Scrolls each of those boxes that is not at its end to its end, at once (not smoothly). Returns how many moved. */
  function scrollToEnd(ref: number | null): number {
    let moved = 0;
    for (const box of boxesFor(ref, true)) {
      if (atEnd(box)) continue;
      box.scrollTo({ top: box.scrollHeight, behavior: 'instant' });
      moved += 1;
    }
    return moved;
  }

  // ---------------------------------------------------------------- dialogs to pick from (B-56)

  /** What an option of a dialog to pick from may be. */
  const PICKER_ITEM = '[role="option"], [role="menuitem"], [role="menuitemradio"], .MuiMenuItem-root, .MuiListItemButton-root';

  /**
   * The control that shows this element when it sits in a group that is shut: an accordion's
   * summary, a <summary>, or a control whose `aria-controls` names the group and that says it is
   * not expanded. The outermost one when groups sit in groups. Null when no shut group holds it.
   */
  function closedGroupOf(element: Element, within: Element): Element | null {
    let opener: Element | null = null;
    for (let node = element.parentElement; node && node !== within && within.contains(node); node = node.parentElement) {
      if (node.classList.contains('MuiAccordion-root') && !node.classList.contains('Mui-expanded')) {
        opener = node.querySelector(':scope > .MuiAccordionSummary-root, :scope > * > .MuiAccordionSummary-root') ?? opener;
      } else if (node.tagName === 'DETAILS' && !(node as HTMLDetailsElement).open) {
        opener = node.querySelector(':scope > summary') ?? opener;
      } else if (node.id) {
        opener = within.querySelector(`[aria-controls~=${quote(node.id)}][aria-expanded="false"]`) ?? opener;
      }
    }
    return opener;
  }

  /** The options of a dialog to pick from, in page order: those on show, and those inside a shut group. */
  function pickerItems(dialog: Element): Element[] {
    return innermost(Array.from(dialog.querySelectorAll(PICKER_ITEM))).filter((item) => isVisible(item) || closedGroupOf(item, dialog) !== null);
  }

  /** The open dialog on top, when it does not hold the field: what the field may have opened. */
  function dialogOver(field: Element): Element | null {
    const dialog = topDialog();
    return dialog && !dialog.contains(field) ? dialog : null;
  }

  /** The dialog a dropdown opened instead of a list: the open dialog on top, when it does not hold the field and holds options. */
  function pickerDialogOf(field: Element): Element | null {
    const dialog = dialogOver(field);
    return dialog && pickerItems(dialog).length > 0 ? dialog : null;
  }

  function pickerItemOf(element: Element, dialog: Element): Element | null {
    const item = element.closest(PICKER_ITEM);
    return item && dialog.contains(item) ? item : null;
  }

  /**
   * The words of an option: its first line, as a name with a second line under it reads. Text in
   * a shut group is not rendered, so there it is all of the option's text.
   */
  function pickerText(item: Element): string {
    const lines = ((item as HTMLElement).innerText ?? '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim());
    return lines.find((line) => line !== '') ?? (item.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function pickerOptions(ref: number): PickerInfo | null {
    const field = refs.get(ref);
    if (!field?.isConnected) return null;
    newPass();
    // Once known, the dialog stays the field's list while a search leaves it with no options:
    // callers that ask whether a dialog to pick from opened look for options in it.
    const dialog = dialogOver(field);
    if (!dialog) return null;
    // The search box is the dialog's first text box; a dialog to pick from has no other.
    const search = elementsOfKind(dialog, 'textbox')[0] ?? null;
    return {
      dialog: keep(dialog),
      search: search ? keep(search) : null,
      options: pickerItems(dialog).map((item) => ({ ...optionInfo(item), text: pickerText(item), shown: isVisible(item) })),
    };
  }

  function groupOpener(ref: number): number | null {
    const item = refs.get(ref);
    const dialog = item?.closest('[role="dialog"], [role="alertdialog"]');
    const opener = item && dialog ? closedGroupOf(item, dialog) : null;
    return opener ? keep(opener) : null;
  }

  /** Words that name a button closing a dialog, in the languages met so far. */
  const CLOSE_WORDS = /^(close|cancel|dismiss|tutup|batal|关闭|取消)$/i;

  function pickerCloser(ref: number): number | null {
    const field = refs.get(ref);
    const dialog = field?.isConnected ? dialogOver(field) : null;
    if (!dialog) return null;
    const buttons = Array.from(dialog.querySelectorAll('button, [role="button"]')).filter((button) => isVisible(button) && !pickerItemOf(button, dialog));
    const named = buttons.find((button) => CLOSE_WORDS.test((button.getAttribute('aria-label') ?? button.getAttribute('title') ?? shownText(button)).trim()));
    const title = dialog.querySelector('.MuiDialogTitle-root, h1, h2, h3');
    const inTitle = buttons.find((button) => kindOf(button) === 'icon button' && title !== null && (title.contains(button) || title.parentElement?.contains(button) === true) && !button.closest('.MuiAccordion-root'));
    const closer = named ?? inTitle;
    return closer ? keep(closer) : null;
  }

  // ---------------------------------------------------------------- pictures

  function maskOff(): void {
    for (const overlay of Array.from(document.querySelectorAll(`[${OVERLAY_ATTRIBUTE}]`))) overlay.remove();
  }

  function maskOn(maskRefs: number[]): void {
    maskOff();
    const layer = document.createElement('div');
    layer.setAttribute(OVERLAY_ATTRIBUTE, '');
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
    for (const ref of maskRefs) {
      const element = refs.get(ref);
      if (!element || !isVisible(element)) continue;
      const box = element.getBoundingClientRect();
      const cover = document.createElement('div');
      cover.setAttribute(OVERLAY_ATTRIBUTE, '');
      cover.style.cssText = `position:absolute;left:${box.left + window.scrollX}px;top:${box.top + window.scrollY}px;width:${box.width}px;height:${box.height}px;background:#ff00ff;`;
      layer.appendChild(cover);
    }
    document.body.appendChild(layer);
  }

  // ---------------------------------------------------------------- facts about the whole page, for `doctor`

  function facts(): PageFacts {
    newPass();
    const kinds: Record<string, number> = {};
    let unclassified = 0;
    let interactive = 0;
    let withTestId = 0;
    const seenIds = new Map<string, number>();
    let emptyTestIds = 0;
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      const testId = testIdOf(element);
      if (testId !== null && isVisible(element)) {
        if (testId === '') emptyTestIds += 1;
        else seenIds.set(testId, (seenIds.get(testId) ?? 0) + 1);
      }
      const kind = kindOf(element);
      if (kind === null || kind === 'row' || (kind !== 'upload' && !isVisible(element))) continue;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      interactive += 1;
      if (testId) withTestId += 1;
      if (kind === 'card' && !element.classList.contains('MuiCardActionArea-root')) unclassified += 1;
    }
    const scripts = Array.from(document.scripts)
      .map((script) => (script.src ? (new URL(script.src, location.href).pathname.split('/').pop() ?? '') : ''))
      .filter((name) => name.length > 0);
    const root = document.querySelector('#root, #app, body > div');
    const react = Boolean(root && Object.keys(root).some((key) => key.startsWith('__reactContainer$') || key.startsWith('__reactFiber$')));
    return {
      react: react || reactPropsKey !== null,
      materialUi: Boolean(document.querySelector('[class*="Mui"]')),
      kinds,
      unclassified,
      interactive,
      withTestId,
      emptyTestIds,
      duplicateTestIds: Array.from(seenIds.entries())
        .filter(([, total]) => total > 1)
        .map(([id]) => id),
      scripts: Array.from(new Set(scripts)).slice(0, 80),
    };
  }

  // ---------------------------------------------------------------- the API

  function resolve(segments: Segment[], purpose: Purpose): ResolveResult {
    newPass();
    const walked = walk(segments);
    if (!walked.ok) return walked.result;
    const element = refine(walked.element, purpose);
    if (!element) return { status: 'wrong kind', kind: kindOf(walked.element), tag: walked.element.tagName.toLowerCase() };
    return { status: 'one', ref: keep(element), info: infoOf(element) };
  }

  function resolveElement(segments: Segment[], purpose: Purpose): Element | null {
    const walked = walk(segments);
    return walked.ok ? refine(walked.element, purpose) : null;
  }

  host.__autoexploreTools = {
    options,
    newPass,
    keep,
    kindOf,
    isVisible,
    isEnabled,
    isChecked,
    isInvalid,
    shownText,
    stableClasses,
    testIdOf,
    looksGenerated,
    elementsOfKind,
    resolveElement,
    linkPath,
    otpGroup,
    calendarButtonOf,
    calendarCells,
    dayCellOf,
    holdsCalendar,
    reactsToClicks,
    valueOf,
    contentRoot,
    scrollBoxOf,
    atEnd,
    pickerDialogOf,
    pickerItemOf,
  };

  // These are added by ladder.ts and probe.ts, which are loaded right after this script.
  const later = (): never => {
    throw new Error('A page script that builds on this one (ladder.ts, probe.ts) is not loaded.');
  };

  host.__autoexplore = {
    resolve,
    count: (segments) => {
      newPass();
      return count(segments);
    },
    element: (ref) => refs.get(ref) ?? null,
    info: (ref) => {
      const element = refs.get(ref);
      if (!element) return null;
      newPass();
      return infoOf(element);
    },
    explain,
    mark,
    state,
    isBlank,
    invalidFields,
    otpBoxes,
    listboxOptions,
    radioGroup,
    calendarButton,
    calendar,
    fileInput,
    maskOn,
    maskOff,
    facts,
    unread,
    scrollToEnd,
    pickerOptions,
    groupOpener,
    pickerCloser,
    describe: later,
    screen: later,
    probe: later,
    probeMark: later,
    probeNew: later,
    probeClosed: later,
  };
}
