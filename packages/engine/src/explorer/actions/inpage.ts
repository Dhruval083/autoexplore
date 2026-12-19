// The explorer's page script: what can be clicked on the screen the page shows now
// (docs/ARCHITECTURE.md, sections 7.3 and 7.13). It runs inside the page, so it is
// self-contained: no imports other than types, and it is injected as text (asPageScript).
// It builds on the core's page scripts: window.__autoexplore and window.__autoexploreTools.
import type { ElementDescription, InPageApi, InPageTools } from '../../core/inpage/types.js';
import type { Kind } from '../../core/selectors/kinds.js';

export type Region = 'main' | 'overlay' | 'shell';

/** One element the page shows, as the page script sees it. */
export interface PageItem {
  kind: Kind;
  region: Region;
  /** A field, or a button that belongs to one (calendar, show password): never clicked in Phase 4. */
  field: boolean;
  enabled: boolean;
  /** Kind, label and checked targets, from the core's ladder. */
  description: ElementDescription;
  /** True when the element carries a usable test id of its own. */
  testId: boolean;
  /** Set for a link: where it leads, and whether it opens a new tab or another site. An empty address: no other page (B-61). */
  link: { newTab: boolean; external: boolean; path: string | null; address: string } | null;
  /** Set for an item of a list (7.7): how many items the list has, and which one this is, from 0. */
  list: { size: number; index: number } | null;
  /** A button Material UI draws as `contained`, or a submit button: the main button of a form is the last one (7.14). */
  primary: boolean;
  /** For a text field: what it allows, with no text (type, keyboard, lengths, lines). Tells look-alike dialogs apart (7.13). */
  limits?: string;
  /** True for the chosen tab. Which tab is chosen is part of the state (B-63). Left out when false. */
  selected?: boolean;
}

/**
 * An error the screen shows instead of its content (7.15, B-49): an open dialog or the page's
 * own text holding an error word, or the development overlay of a crash. Page text.
 */
export interface PageError {
  kind: 'dialog' | 'page' | 'crash';
  /** The error word that matched, as given; for a crash, the overlay's heading. */
  phrase: string;
  /** The line of text that holds it, 200 characters at most. */
  text: string;
}

export interface PageLook {
  /** Path of the address, without parameters. */
  path: string;
  /** What is open on top of the page, if anything. */
  overlay: 'dialog' | 'menu' | null;
  /** The error the screen shows, if any. Not looked for under an open menu. Left out by looks made before B-49. */
  error?: PageError | null;
  /** True when the page shows a shell (header, top menu). */
  shell: boolean;
  items: PageItem[];
  /** Items left out because they are later items of a list, past `rows per list`. */
  listed: number;
  /** True when a box of text in the dialog, or in the page content, is not scrolled to its end (B-55). Left out when false. */
  unread?: boolean;
}

export function discoverMain(): void {
  const host = window as unknown as {
    __autoexplore?: InPageApi;
    __autoexploreTools?: InPageTools;
    __autoexploreDiscover?: (rowsPerList?: number, errorWords?: readonly string[]) => PageLook | null;
    __autoexploreRegion?: () => { element: Element; region: 'overlay' | 'main' } | null;
  };

  const SHELL = 'header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]';
  /** The frame of the site around every page: its header and footer (B-63). A nav is not, since a breadcrumb is one. */
  const SITE_FRAME = 'header, footer, [role="banner"], [role="contentinfo"]';
  const FIELD_KINDS = new Set(['textbox', 'password', 'otp', 'autocomplete', 'date', 'select', 'checkbox', 'switch', 'radio', 'upload']);
  const FIELD_ROOT = '.MuiFormControl-root, .MuiTextField-root, .MuiInputBase-root, .MuiAutocomplete-root, .MuiInputAdornment-root';
  const LIST_ITEM = 'tr, li, [role="row"], [role="listitem"]';
  // Items of these lead to different places even when they look alike: never one list.
  const NOT_A_LIST = 'nav, [role="navigation"], [role="menu"], [role="menubar"], [role="tablist"], [role="listbox"], [role="tree"]';
  const NEVER_LISTED = new Set(['menu item', 'tab']);
  const SKIPPED = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH']);
  /** The development overlays that cover the page when the app threw or did not build (B-49). */
  const CRASH_OVERLAYS = '#webpack-dev-server-client-overlay, vite-error-overlay';
  /** Text inside these never makes an error screen: fields, their labels and messages (validation), buttons and links (B-49). */
  const NOT_ERROR_TEXT = [
    'label', 'legend', 'input', 'textarea', 'select', 'option', 'button', 'a',
    '[role="button"]', '[role="link"]', '[role="tab"]', '[role="option"]', '[role="listbox"]', '[role="combobox"]', '[role="menuitem"]',
    '.MuiFormHelperText-root', '.MuiFormControl-root', '.MuiInputBase-root', '.MuiAutocomplete-root', '.MuiFormLabel-root', '.MuiInputLabel-root',
  ].join(', ');
  const MOST_TEXT = 200;
  /** Parts of a line of text: their words count with the block around them. */
  const INLINE_TAGS = new Set(['B', 'STRONG', 'EM', 'I', 'U', 'S', 'SPAN', 'SMALL', 'CODE', 'MARK', 'SUB', 'SUP', 'ABBR', 'CITE', 'Q', 'TIME', 'FONT']);

  /** The dialog or menu on top of the page, if one is open. A dropdown list or a calendar is not one. */
  function overlayOf(tools: InPageTools): { element: Element; kind: 'dialog' | 'menu' } | null {
    const found: Array<{ element: Element; kind: 'dialog' | 'menu' }> = [];
    for (const element of Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]'))) {
      if (!tools.isVisible(element)) continue;
      if (tools.holdsCalendar(element) || element.closest('[role="tooltip"]')) continue;
      const kind = element.getAttribute('role') === 'menu' ? 'menu' : 'dialog';
      // A dialog Material UI builds for a menu holds the menu: the menu is what counts.
      if (kind === 'dialog' && element.closest('.MuiPopover-root, .MuiPopper-root') && !element.querySelector('[role="menu"]')) continue;
      if (kind === 'dialog' && element.querySelector('[role="menu"]')) continue;
      found.push({ element, kind });
    }
    return found[found.length - 1] ?? null;
  }

  function normalisedTestId(tools: InPageTools, element: Element): string {
    const id = tools.testIdOf(element);
    return id ? id.replace(/\d+/g, '#') : '';
  }

  /** The shape of an element and what is inside it, with no text: tags, roles, classes and test ids with digits replaced. */
  function shapeOf(tools: InPageTools, element: Element, depth = 0): string {
    if (SKIPPED.has(element.tagName.toUpperCase())) return '';
    // The ripple of a button that has the focus comes and goes: it says nothing about the shape.
    if (element.classList.contains('MuiTouchRipple-root')) return '';
    // Classes such as Mui-selected or Mui-expanded say what state an element is in, not what it is.
    const classes = tools.stableClasses(element).split(' ').filter((name) => name !== '' && !name.startsWith('Mui-')).join(' ');
    const own = `${element.tagName.toLowerCase()}.${element.getAttribute('role') ?? ''}.${classes}.${normalisedTestId(tools, element)}`;
    if (depth >= 4) return own;
    const inner = Array.from(element.children)
      .map((child) => shapeOf(tools, child, depth + 1))
      .filter((part) => part !== '')
      .join(',');
    return inner === '' ? own : `${own}(${inner})`;
  }

  /**
   * Where the first link inside an element leads, with numbers replaced: the rows of a list of
   * records lead to the same kind of page, a list of shortcuts leads to different pages.
   */
  function linkPatternOf(element: Element): string {
    const anchor = element.matches('a[href]') ? element : element.querySelector('a[href]');
    return anchor ? (anchor.getAttribute('href') ?? '').split(/[?#]/)[0]!.replace(/\d+/g, '#') : '';
  }

  /**
   * The list item an element belongs to, when the app says it is a list: a table row or list
   * item with siblings of the same shape, or an element whose test id is the same as its
   * neighbours' once digits are replaced. Cards that only look alike are not a list (B-33).
   */
  function listItemOf(tools: InPageTools, element: Element, kind: string, scope: Element): { item: Element; siblings: Element[] } | null {
    if (NEVER_LISTED.has(kind) || element.closest(NOT_A_LIST)) return null;
    const row = element.closest(LIST_ITEM);
    if (row && scope.contains(row) && row.parentElement) {
      const shape = shapeOf(tools, row);
      const leadsTo = linkPatternOf(row);
      const siblings = Array.from(row.parentElement.children).filter(
        (child) => child.tagName === row.tagName && shapeOf(tools, child) === shape && linkPatternOf(child) === leadsTo,
      );
      if (siblings.length > 1) return { item: row, siblings };
    }
    for (let node: Element | null = element, depth = 0; node && node !== scope && depth < 6; node = node.parentElement, depth += 1) {
      const id = normalisedTestId(tools, node);
      const parent = node.parentElement;
      if (id === '' || !parent) continue;
      const shape = shapeOf(tools, node);
      // Items of a list sit side by side, or each in a wrapper of its own (a grid cell).
      const container = parent.parentElement ?? parent;
      const siblings = Array.from(container.querySelectorAll('*')).filter(
        (other) => normalisedTestId(tools, other) === id && (other.parentElement === parent || other.parentElement?.parentElement === parent.parentElement) && shapeOf(tools, other) === shape,
      );
      if (siblings.length > 1) return { item: node, siblings };
      return null;
    }
    return null;
  }

  /**
   * The page's own part around `<main>` (B-63). Some apps put a page's title and tabs above
   * `<main>`, in the same page container, and only the chosen tab's content in `<main>`. That
   * container is the outermost ancestor of `<main>` that holds no header or footer of the site
   * outside `<main>`. Navs, such as a breadcrumb, do not stop it: what is in a nav is read as
   * the shell either way. Null when `<main>` sits right beside the site's header and footer, as
   * in most apps.
   */
  function pageAround(root: Element): Element | null {
    let around: Element | null = null;
    for (let node = root.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (Array.from(node.querySelectorAll(SITE_FRAME)).some((part) => !root.contains(part))) break;
      around = node;
    }
    return around;
  }

  function covered(element: Element): boolean {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    // Outside the window the click scrolls it into view first, so nothing can be said.
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
    const top = document.elementFromPoint(x, y);
    return top !== null && top !== element && !element.contains(top) && !top.contains(element);
  }

  function linkOf(tools: InPageTools, element: Element): PageItem['link'] {
    const anchor = (element.tagName === 'A' ? element : element.closest('a[href]')) as HTMLAnchorElement | null;
    if (!anchor) return null;
    // An <a> with no address leads to no other page: the app's code does what its click does,
    // such as opening a document in a tab that is closed again (B-61). Its target means nothing.
    if (!anchor.hasAttribute('href')) return { newTab: false, external: false, path: null, address: '' };
    const href = anchor.getAttribute('href') ?? '';
    let external: boolean;
    let address = href;
    try {
      const url = new URL(anchor.href, location.href);
      external = /^https?:$/.test(url.protocol) && url.origin !== location.origin;
      address = external ? `${url.origin}${url.pathname}` : url.pathname;
    } catch {
      external = false;
    }
    // An empty href, or one to a spot on the same page, leads to no other page.
    const nowhere = href.trim() === '' || href.trim().startsWith('#');
    return { newTab: (anchor.getAttribute('target') ?? '').toLowerCase() === '_blank', external, path: nowhere ? null : tools.linkPath(anchor), address: nowhere ? '' : address };
  }

  /** What a text field allows, with no text: its type, keyboard, lengths and lines. Null for other elements. */
  function limitsOf(element: Element): string | null {
    const input = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : element.querySelector('input:not([type="hidden"]), textarea');
    if (!input) return null;
    const type = input instanceof HTMLTextAreaElement ? 'lines' : (input.getAttribute('type') ?? 'text').toLowerCase();
    return [type, input.getAttribute('inputmode') ?? '', input.getAttribute('maxlength') ?? '', input.getAttribute('minlength') ?? ''].join('|');
  }

  /** A button drawn as the main one: Material UI's `contained` variant, or a submit button. */
  function isPrimary(element: Element): boolean {
    if (element.classList.contains('MuiButton-contained')) return true;
    return element.tagName === 'BUTTON' && (element.getAttribute('type') ?? '').toLowerCase() === 'submit';
  }

  /** The error word in a text, or null. Case does not matter; a word of letters or digits matches whole words only. */
  function errorWordIn(text: string, words: readonly string[]): string | null {
    const plain = text.replace(/\s+/g, ' ').toLowerCase();
    const edge = /[a-z0-9]/;
    for (const word of words) {
      const wanted = word.replace(/\s+/g, ' ').trim().toLowerCase();
      if (wanted === '') continue;
      for (let at = plain.indexOf(wanted); at >= 0; at = plain.indexOf(wanted, at + 1)) {
        const before = at > 0 ? plain[at - 1]! : '';
        const after = plain[at + wanted.length] ?? '';
        const startOk = before === '' || !edge.test(wanted[0]!) || !edge.test(before);
        const endOk = after === '' || !edge.test(wanted[wanted.length - 1]!) || !edge.test(after);
        if (startOk && endOk) return word;
      }
    }
    return null;
  }

  /** A text tidied and cut to 200 characters. */
  function shortText(text: string): string {
    const tidy = text.replace(/\s+/g, ' ').trim();
    return tidy.length > MOST_TEXT ? `${tidy.slice(0, MOST_TEXT - 1)}\u2026` : tidy;
  }

  /** The development overlay of a crash, when one covers the page: its heading and its first message. */
  function crashOf(tools: InPageTools): PageError | null {
    for (const element of Array.from(document.querySelectorAll(CRASH_OVERLAYS))) {
      if (!tools.isVisible(element)) continue;
      let text: string;
      try {
        const inner = element instanceof HTMLIFrameElement ? element.contentDocument?.body : null;
        text = (inner as HTMLElement | null | undefined)?.innerText ?? element.shadowRoot?.textContent ?? element.textContent ?? '';
      } catch {
        text = '';
      }
      const lines = text.split(/\n+/).map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line !== '' && line !== '\u00d7');
      const heading = lines.find((line) => /^(uncaught runtime errors|compiled with problems)/i.test(line));
      const message = lines.find((line) => line !== heading && !/^(error|warning)s?:?$/i.test(line) && !/^(uncaught runtime errors|compiled with problems)/i.test(line)) ?? '';
      return {
        kind: 'crash',
        phrase: heading ? heading.replace(/:\s*$/, '') : 'Development error overlay',
        text: shortText(message),
      };
    }
    return null;
  }

  /**
   * The first error word in the text of a part of the page, block by block (a paragraph, a
   * heading, an alert; bold or other inline parts count with their block). Fields, their
   * labels and messages, buttons and links, and for the page the header, menu and footer, are
   * left out (B-49).
   */
  function errorTextIn(tools: InPageTools, scope: Element, words: readonly string[], skipShell: boolean): { phrase: string; text: string } | null {
    const squeeze = (text: string): string => text.replace(/\s+/g, '').toLowerCase();
    const everything = squeeze(scope.textContent ?? '');
    if (!words.some((word) => squeeze(word) !== '' && everything.includes(squeeze(word)))) return null;
    const blocks = new Map<Element, string>();
    const visible = new Map<Element, boolean>();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const text = node.textContent ?? '';
      if (!parent || text.trim() === '' || SKIPPED.has(parent.tagName.toUpperCase())) continue;
      if (parent.closest(NOT_ERROR_TEXT) || (skipShell && parent.closest(SHELL))) continue;
      let shown = visible.get(parent);
      if (shown === undefined) {
        shown = tools.isVisible(parent);
        visible.set(parent, shown);
      }
      if (!shown) continue;
      let block: Element = parent;
      while (INLINE_TAGS.has(block.tagName.toUpperCase()) && block !== scope && block.parentElement) block = block.parentElement;
      blocks.set(block, `${blocks.get(block) ?? ''}${text}`);
    }
    for (const text of blocks.values()) {
      const phrase = errorWordIn(text, words);
      if (phrase !== null) return { phrase, text: shortText(text) };
    }
    return null;
  }

  /** The error the screen shows: a crash first, then the open dialog, then the page itself. Nothing under an open menu. */
  function errorOf(tools: InPageTools, overlay: { element: Element; kind: 'dialog' | 'menu' } | null, root: Element, words: readonly string[]): PageError | null {
    const crash = crashOf(tools);
    if (crash) return crash;
    if (overlay?.kind === 'menu') return null;
    if (overlay) {
      const found = errorTextIn(tools, overlay.element, words, false);
      return found ? { kind: 'dialog', ...found } : null;
    }
    const found = errorTextIn(tools, root, words, true);
    return found ? { kind: 'page', ...found } : null;
  }

  /** The part of the page a form lives in: the open dialog, otherwise the content of the page. */
  host.__autoexploreRegion = () => {
    const tools = host.__autoexploreTools;
    if (!tools) return null;
    const overlay = overlayOf(tools);
    if (overlay) return overlay.kind === 'dialog' ? { element: overlay.element, region: 'overlay' } : null;
    return { element: tools.contentRoot() ?? document.body, region: 'main' };
  };

  host.__autoexploreDiscover = (rowsPerList = 1, errorWords = []) => {
    const tools = host.__autoexploreTools;
    const api = host.__autoexplore;
    if (!tools || !api) return null;
    tools.newPass();
    // A fixed header can cover what a click scrolled under it. At the top nothing is under it.
    window.scrollTo(0, 0);
    const path = location.pathname.replace(/\/+$/, '') === '' ? '/' : location.pathname;
    const overlay = overlayOf(tools);
    const root = tools.contentRoot() ?? document.body;

    const scopes: Array<{ element: Element; region: Region }> = [];
    if (overlay) {
      scopes.push({ element: overlay.element, region: 'overlay' });
    } else {
      scopes.push({ element: root, region: 'main' });
      // What the page shows around `<main>`, such as its tabs, is the page's own too (B-63). It
      // comes after `<main>`, so the items in `<main>` keep their order and keys.
      const around = root === document.body ? null : pageAround(root);
      if (around) scopes.push({ element: around, region: 'main' });
      // The outermost header, nav and footer parts outside the content. A page with no main
      // part has the whole body as its content: its header and menu are still the shell.
      for (const shell of Array.from(document.querySelectorAll(SHELL))) {
        if (shell.parentElement?.closest(SHELL)) continue;
        if (root === document.body || !root.contains(shell)) scopes.push({ element: shell, region: 'shell' });
      }
    }
    const shell = Array.from(document.querySelectorAll(SHELL)).some((element) => tools.isVisible(element));

    const items: PageItem[] = [];
    const taken = new Set<Element>();
    let listed = 0;
    for (const scope of scopes) {
      const candidates = Array.from(scope.element.querySelectorAll('*'));
      for (const element of candidates) {
        if (taken.has(element)) continue;
        // The part around `<main>` leaves out `<main>` itself, which was read first (B-63).
        if (scope.element !== root && scope.region === 'main' && root.contains(element)) continue;
        if (scope.region === 'main' && element.closest(SHELL) && element.closest(SHELL) !== scope.element && root !== document.body) continue;
        if (scope.region === 'main' && root === document.body && element.closest(SHELL)) continue;
        const kind = tools.kindOf(element);
        if (kind === null || kind === 'row') continue;
        if (kind !== 'upload' && !tools.isVisible(element)) continue;
        const box = element.getBoundingClientRect();
        if (kind !== 'upload' && (box.width === 0 || box.height === 0)) continue;
        if (kind !== 'upload' && covered(element)) continue;
        taken.add(element);

        const list = listItemOf(tools, element, kind, scope.element);
        let listNote: PageItem['list'] = null;
        if (list) {
          const index = list.siblings.indexOf(list.item);
          if (index >= Math.max(1, rowsPerList)) {
            listed += 1;
            continue;
          }
          listNote = { size: list.siblings.length, index };
        }

        // A button that holds or labels a file input only opens the file window: it is part of the upload field.
        const filePicker =
          element.querySelector('input[type="file"]') !== null || (element instanceof HTMLLabelElement && element.control instanceof HTMLInputElement && element.control.type === 'file');
        const field = FIELD_KINDS.has(kind) || ((kind === 'button' || kind === 'icon button') && (element.closest(FIELD_ROOT) !== null || filePicker));
        const description = api.describe(element, field ? 'any' : 'click');
        if (!description) continue;
        items.push({
          kind,
          region: scope.region,
          field,
          enabled: tools.isEnabled(element),
          description,
          testId: Boolean(tools.testIdOf(element)),
          link: linkOf(tools, element),
          list: listNote,
          primary: !field && kind === 'button' && isPrimary(element),
          ...(kind === 'textbox' && limitsOf(element) !== null ? { limits: limitsOf(element) as string } : {}),
          ...(kind === 'tab' && (element.getAttribute('aria-selected') === 'true' || element.classList.contains('Mui-selected')) ? { selected: true } : {}),
        });
      }
    }
    const unread = api.unread(null, false) > 0;
    return { path, overlay: overlay ? overlay.kind : null, error: errorOf(tools, overlay, root, errorWords), shell, items, listed, ...(unread ? { unread } : {}) };
  };
}
