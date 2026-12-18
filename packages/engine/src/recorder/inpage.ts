// The recorder's listener inside the page. It hears what the person does, works out what
// that was and which element it was done to, and sends one message per action to Node
// (docs/ARCHITECTURE.md, section 9). It never stops or changes an event.
//
// IMPORTANT: `recorderMain` is turned into text and injected into the page, after the core's
// page scripts. It must be self-contained: no imports other than types, nothing from the
// surrounding file. It builds on `window.__autoexplore` and `window.__autoexploreTools`.
import type { InPageApi, InPageTools, Kind, PickerOption, Purpose, ScreenFacts } from '../core/index.js';
import type { LeftOutReason, RecorderEvent, SeenElement } from './events.js';

/** The name of the function Node puts on the window to receive the messages. */
export const RECORD_BINDING = '__autoexploreRecord';

export function recorderMain(): void {
  // Only the top page is recorded, not what sits inside an embedded frame.
  if (window.top !== window) return;
  const host = window as unknown as {
    __autoexplore?: InPageApi;
    __autoexploreTools?: InPageTools;
    __autoexploreRecord?: (event: RecorderEvent) => void;
    __autoexploreRecorder?: { flush(): void };
  };
  if (host.__autoexploreRecorder) return;

  const TYPING_KINDS: Array<Kind | null> = ['textbox', 'password', 'otp', 'autocomplete', 'date'];
  const NO_TYPING = ['checkbox', 'radio', 'file', 'range', 'color', 'hidden', 'submit', 'button', 'reset', 'image', 'date'];
  const KEYS = ['Enter', 'Escape', 'ArrowDown', 'ArrowUp'];
  /** How long the page must have been still before a new screen is reported, in milliseconds. */
  const QUIET_MS = 400;
  /** Kinds that a box of text may keep off until it has been read to its end (B-55). */
  const LOCKABLE: Kind[] = ['button', 'icon button', 'checkbox', 'switch', 'radio'];
  /** Dropdown lists, menus and tooltips that pop up: scrolling them is never a step. */
  const POPPED = '.MuiPopover-root, .MuiPopper-root, [role="listbox"], [role="menu"], [role="tooltip"]';
  /** How long after the last scroll event a scroll counts as over, in milliseconds. */
  const SCROLL_QUIET_MS = 300;
  /** How long after a press on a dropdown a dialog that shows may still be what it opened, in milliseconds (B-56). */
  const PICKER_WAIT_MS = 5000;

  const pageId = Math.random().toString(36).slice(2, 8);
  const ids = new WeakMap<Element, string>();
  let nextId = 1;

  function parts(): { api: InPageApi; tools: InPageTools } | null {
    const api = host.__autoexplore;
    const tools = host.__autoexploreTools;
    return api && tools ? { api, tools } : null;
  }

  function send(event: RecorderEvent): void {
    try {
      host.__autoexploreRecord?.(event);
    } catch {
      // The window is closing. Nothing more can be recorded.
    }
  }

  function see(element: Element, purpose: Purpose): SeenElement | null {
    const description = parts()?.api.describe(element, purpose);
    if (!description) return null;
    let id = ids.get(element);
    if (!id) {
      id = `${pageId}-${nextId}`;
      nextId += 1;
      ids.set(element, id);
    }
    return { id, ...description };
  }

  function targetOf(event: Event): Element | null {
    const first = event.composedPath()[0] ?? event.target;
    if (first instanceof Element) return first;
    return first instanceof Node ? first.parentElement : null;
  }

  /** The thing a person means when they click here: the nearest element the tool has a kind for. */
  function actorOf(start: Element): { element: Element; kind: Kind } | null {
    const tools = parts()?.tools;
    if (!tools) return null;
    let node: Element | null = start;
    while (node && node !== document.documentElement) {
      const kind = tools.kindOf(node);
      // A table row counts only when the row itself reacts to clicks.
      if (kind !== null && (kind !== 'row' || tools.reactsToClicks(node))) return { element: node, kind };
      node = node.parentElement;
    }
    return null;
  }

  // ---------------------------------------------------------------- dialogs to pick from (B-56)

  /**
   * The dropdown pressed last, for a dialog it may open instead of a list: the screen it was
   * pressed on, when, and the dialog once it shows.
   */
  let pickerPress: { owner: Element; seen: SeenElement; screen: ScreenFacts; time: number; dialog: Element | null } | null = null;

  interface OpenPicker {
    owner: Element;
    seen: SeenElement;
    screen: ScreenFacts;
    dialog: Element;
  }

  /** The dialog with its backdrop: a click there is part of picking, or a pick given up. */
  function pickerArea(dialog: Element): Element {
    return dialog.closest('.MuiModal-root, .MuiDialog-root') ?? dialog;
  }

  /** The dialog that the dropdown pressed last opened instead of a list, while it is open. */
  function pickerNow(): OpenPicker | null {
    const tools = parts()?.tools;
    const press = pickerPress;
    if (!tools || !press) return null;
    if (press.dialog) {
      if (press.dialog.isConnected && tools.isVisible(press.dialog)) return { owner: press.owner, seen: press.seen, screen: press.screen, dialog: press.dialog };
      // It closed: picked or given up.
      pickerPress = null;
      return null;
    }
    if (!press.owner.isConnected || performance.now() - press.time > PICKER_WAIT_MS) return null;
    const dialog = tools.pickerDialogOf(press.owner);
    if (!dialog) return null;
    press.dialog = dialog;
    return { owner: press.owner, seen: press.seen, screen: press.screen, dialog };
  }

  /**
   * The person picked this option in the dialog the dropdown opened: one `select` on the
   * dropdown, on the screen it was pressed on. By value when the option has one of its own,
   * else by its words when the dialog has a search box, else by its position.
   */
  function pickedInDialog(item: Element, open: OpenPicker): void {
    const both = parts();
    pickerPress = null;
    if (!both) return;
    finishTyping();
    const info = both.api.pickerOptions(both.tools.keep(open.owner));
    const options = info?.options ?? [];
    const index = options.findIndex((entry) => both.api.element(entry.ref) === item);
    if (!info || index < 0) return;
    const spec = optionSpec(options.map((entry) => entry.value), index);
    const words = (options[index] as PickerOption).text;
    if (!spec.startsWith('value=') && info.search !== null && words !== '') {
      send({ type: 'chosen', screen: open.screen, element: open.seen, search: words });
    } else {
      send({ type: 'chosen', screen: open.screen, element: open.seen, option: spec });
    }
  }

  // ---------------------------------------------------------------- screens

  let lastScreen = '';

  /** The scroll going on now: the box (null: the page), and what was off when it began. */
  let scrolling: { box: Element | null; off: Element[]; timer: number } | null = null;
  /** A scroll that reached the end while what it may turn on was still off. A click on one of those proves it mattered. */
  let reachedEnd: { box: Element | null; off: Element[] } | null = null;
  /** The boxes whose scroll is already a step on this screen. The page is the document. */
  let scrolledHere = new Set<Element | Document>();

  function reportScreen(): void {
    const both = parts();
    if (!both || !document.body) return;
    // A dialog to pick from is not a screen, as a dropdown list is not (B-56).
    if (pickerNow()) return;
    const screen = both.api.screen();
    const key = `${screen.path}|${screen.dialog}|${screen.title}`;
    if (key === lastScreen) return;
    lastScreen = key;
    scrolledHere = new Set();
    reachedEnd = null;
    send({ type: 'screen', screen });
  }

  setInterval(() => {
    const both = parts();
    if (!both || !document.body) return;
    // A dialog a dropdown opened is noticed as soon as it shows, before the page is quiet.
    pickerNow();
    const state = both.api.state(null);
    if (state.loaded && !state.busy && state.quietMs >= QUIET_MS) reportScreen();
  }, 200);

  // ---------------------------------------------------------------- scrolling (B-55)

  /** What is shown and off now, among the kinds a box of text may keep off. */
  function offNow(): Element[] {
    const tools = parts()?.tools;
    if (!tools) return [];
    return LOCKABLE.flatMap((kind) => tools.elementsOfKind(document.documentElement, kind)).filter((element) => tools.isVisible(element) && !tools.isEnabled(element));
  }

  function boxAtEnd(box: Element | null): boolean {
    const tools = parts()?.tools;
    return tools ? tools.atEnd(box ?? document.scrollingElement ?? document.documentElement) : false;
  }

  /** Writes the scroll of this box (null: the page) as a step, once per screen. */
  function reportScrolled(box: Element | null): void {
    const both = parts();
    if (!both) return;
    reachedEnd = null;
    const key = box ?? document;
    if (scrolledHere.has(key)) return;
    scrolledHere.add(key);
    finishTyping();
    const seen = box ? see(box, 'any') : null;
    send({ type: 'scrolled', screen: both.api.screen(), element: seen && seen.targets.length > 0 ? seen : null });
  }

  /** The scroll is over. It is a step when it reached the end and turned on something that was off when it began. */
  function finishScroll(): void {
    const tools = parts()?.tools;
    const done = scrolling;
    scrolling = null;
    if (!tools || !done) return;
    window.clearTimeout(done.timer);
    if (done.off.length === 0 || !boxAtEnd(done.box)) return;
    tools.newPass();
    if (done.off.some((element) => element.isConnected && tools.isEnabled(element))) reportScrolled(done.box);
    // The app may turn the button on a moment later: the click on it decides.
    else reachedEnd = { box: done.box, off: done.off };
  }

  function onScroll(event: Event): void {
    const both = parts();
    if (!both) return;
    const target = event.target;
    const box = target instanceof Element && target !== document.documentElement && target !== document.body ? target : null;
    if (box?.closest(POPPED)) return;
    const open = pickerNow();
    if (open && box && pickerArea(open.dialog).contains(box)) return;
    if (scrolling && scrolling.box !== box) finishScroll();
    if (!scrolling) {
      both.tools.newPass();
      scrolling = { box, off: offNow(), timer: 0 };
    }
    window.clearTimeout(scrolling.timer);
    scrolling.timer = window.setTimeout(finishScroll, SCROLL_QUIET_MS);
  }

  /**
   * Before a click is reported: a scroll that has just ended comes first, and a click on what
   * it kept off proves it mattered. A click on anything else is another action: what turns on
   * after it is not the scroll's doing.
   */
  function beforeClick(target: Element): void {
    finishScroll();
    const end = reachedEnd;
    reachedEnd = null;
    if (end && boxAtEnd(end.box) && end.off.some((element) => element === target || element.contains(target))) reportScrolled(end.box);
  }

  /** The person typed, picked or pressed a key: what turns on now is that action's doing, not a scroll's. */
  function otherAction(): void {
    if (scrolling) scrolling.off = [];
    reachedEnd = null;
  }

  // ---------------------------------------------------------------- typing

  let typing: { field: Element; seen: SeenElement; screen: ScreenFacts; timer: number; sent: string | undefined } | null = null;

  function reportTyping(): void {
    const both = parts();
    if (!typing || !both) return;
    window.clearTimeout(typing.timer);
    const value = both.tools.valueOf(typing.field) ?? '';
    if (value === typing.sent) return;
    typing.sent = value;
    send({ type: 'typed', screen: typing.screen, element: typing.seen, value });
  }

  /** Sends what the field holds now, before anything else is reported. */
  function finishTyping(): void {
    reportTyping();
    typing = null;
  }

  // ---------------------------------------------------------------- dropdowns, radios, calendars

  /** The dropdown or autocomplete the person opened last. */
  let opened: { element: Element; seen: SeenElement } | null = null;
  /** The date field whose calendar the person opened last. */
  let dateField: { element: Element; seen: SeenElement } | null = null;

  function remember(element: Element, kind: Kind): void {
    if (kind === 'select' || kind === 'autocomplete') {
      const seen = see(element, 'choose');
      if (seen) opened = { element, seen };
      // A dropdown may open a dialog to pick from instead of its list (B-56).
      const api = parts()?.api;
      if (seen && api && kind === 'select') pickerPress = { owner: element, seen, screen: api.screen(), time: performance.now(), dialog: null };
    } else if (kind === 'date') {
      const seen = see(element, 'date');
      if (seen) dateField = { element, seen };
    }
  }

  /**
   * The date field whose input box holds this element, if any: its calendar button, its
   * clickable adornment, or the field itself. A click there opens the calendar, and is part of
   * picking the date, not a step of its own (B-34).
   */
  function dateFieldOf(element: Element): Element | null {
    const tools = parts()?.tools;
    if (!tools) return null;
    const around = element.closest('.MuiInputBase-root') ?? element.closest('.MuiInputAdornment-root')?.parentElement ?? element.parentElement;
    const inputs = around ? Array.from(around.querySelectorAll('input')) : [];
    return (
      inputs.find((input) => {
        if (tools.kindOf(input) !== 'date') return false;
        const opener = tools.calendarButtonOf(input);
        return input === element || (opener !== null && (opener === element || opener.contains(element) || element.contains(opener)));
      }) ?? null
    );
  }

  /** How an `option:` line names one of a list of options: by its value when that is safe, else by position. */
  function optionSpec(values: Array<string | null>, index: number): string {
    const value = values[index];
    const unique = value !== null && value !== undefined && value !== '' && value !== 'on' && values.filter((other) => other === value).length === 1;
    return unique && !/\s/.test(value) ? `value=${value}` : String(index + 1);
  }

  function ownerOf(list: Element): Element | null {
    const tools = parts()?.tools;
    if (!tools) return null;
    if (list.id) {
      const linked = Array.from(document.querySelectorAll('[aria-controls], [aria-owns]')).find(
        (element) => element.getAttribute('aria-controls') === list.id || element.getAttribute('aria-owns') === list.id,
      );
      const kind = linked ? tools.kindOf(linked) : null;
      if (linked && (kind === 'select' || kind === 'autocomplete')) return linked;
    }
    if (opened?.element.isConnected) return opened.element;
    const active = document.activeElement;
    const kind = active ? tools.kindOf(active) : null;
    return active && (kind === 'select' || kind === 'autocomplete') ? active : null;
  }

  function optionPicked(option: Element, list: Element, screen: ScreenFacts): void {
    const both = parts();
    if (!both) return;
    // The dropdown opened a list, not a dialog.
    pickerPress = null;
    const owner = ownerOf(list);
    if (!owner) {
      // A list that belongs to nothing the tool knows: the best that can be written is a click.
      const seen = see(option, 'click');
      if (seen && (seen.targets.length > 0 || seen.text)) send({ type: 'click', screen, element: seen });
      return;
    }
    const options = both.api.listboxOptions(both.tools.keep(owner)) ?? [];
    const index = options.findIndex((entry) => both.api.element(entry.ref) === option);
    if (index < 0) return;
    const seen = opened?.element === owner ? opened.seen : see(owner, 'choose');
    if (seen) send({ type: 'chosen', screen, element: seen, option: optionSpec(options.map((entry) => entry.value), index) });
  }

  function radioPicked(radio: Element, screen: ScreenFacts): void {
    const both = parts();
    if (!both) return;
    const group = both.api.radioGroup(both.tools.keep(radio));
    const index = group.findIndex((entry) => both.api.element(entry.ref) === radio);
    const first = group[0] ? both.api.element(group[0].ref) : null;
    if (index < 0 || !first) return;
    const seen = see(first, 'choose');
    if (seen) send({ type: 'chosen', screen, element: seen, option: optionSpec(group.map((entry) => entry.value), index) });
  }

  function dayPicked(cell: Element, time: number, screen: ScreenFacts): void {
    const tools = parts()?.tools;
    if (!tools) return;
    let field = dateField?.element.isConnected ? dateField : null;
    if (!field) {
      const only = tools.elementsOfKind(document.documentElement, 'date');
      const seen = only.length === 1 && only[0] ? see(only[0], 'date') : null;
      if (seen && only[0]) field = { element: only[0], seen };
    }
    if (field) {
      send({ type: 'date', screen, element: field.seen, time });
      return;
    }
    // A calendar that belongs to no field the tool knows: the best that can be written is a click.
    const seen = see(cell, 'click');
    if (seen && (seen.targets.length > 0 || seen.text)) send({ type: 'click', screen, element: seen });
  }

  /** The popup of the calendar seen last. It stays the calendar while it shows a grid of months or years instead of days. */
  let lastCalendar: Element | null = null;

  /** The popup of the open calendar, when there is one. */
  function openCalendar(): Element | null {
    const tools = parts()?.tools;
    if (!tools) return null;
    const cell = tools.calendarCells()[0]?.cell;
    if (cell) {
      lastCalendar = cell.closest('[role="dialog"], [role="alertdialog"], .MuiPopover-root, .MuiPopper-root') ?? cell.parentElement?.parentElement ?? null;
      return lastCalendar;
    }
    // The month or year dropdown of the calendar replaced the days with its own grid (B-35).
    return lastCalendar?.isConnected && tools.isVisible(lastCalendar) ? lastCalendar : null;
  }

  // ---------------------------------------------------------------- the events

  /** The last Enter pressed in a field: when, and in which field. */
  let enterIn: { time: number; field: Element } | null = null;

  /**
   * Enter in a field of a form makes the browser click the form's own button. That click was
   * not made by the person: the `press` step already says what they did.
   */
  function madeByEnter(event: Event, target: Element): boolean {
    if ((event as MouseEvent).detail !== 0 || !enterIn) return false;
    return performance.now() - enterIn.time < 300 && target !== enterIn.field && !enterIn.field.contains(target);
  }

  /** The person clicked this element, or pressed Enter or Space on it. Says what that was. */
  function used(element: Element, kind: Kind, screen: ScreenFacts): void {
    const tools = parts()?.tools;
    if (!tools) return;
    if (kind === 'select' || kind === 'autocomplete' || kind === 'date') {
      remember(element, kind);
      return;
    }
    if (kind === 'textbox' || kind === 'password' || kind === 'otp' || kind === 'upload') return;
    if (kind === 'checkbox' || kind === 'switch' || kind === 'radio') {
      // A real checkbox or radio reports its new state through "change". One built from
      // other elements does not, so its state is read once the app has handled the click.
      if (element.tagName === 'INPUT') return;
      window.setTimeout(() => {
        if (kind === 'radio') {
          radioPicked(element, screen);
          return;
        }
        const seen = see(element, 'check');
        if (seen) send({ type: 'checked', screen, element: seen, on: tools.isChecked(element) });
      }, 0);
      return;
    }
    if (kind === 'icon button' || kind === 'button') {
      const field = dateFieldOf(element);
      if (field) {
        remember(field, 'date');
        return;
      }
    }
    const away = leadsAway(element);
    if (away) {
      send({ type: 'left out', screen, why: away });
      return;
    }
    const seen = see(element, 'click');
    if (seen) send({ type: 'click', screen, element: seen });
  }

  /**
   * Set when the element is a link, or sits in one, that leads to another site or opens a new
   * tab. A replay stays in the app's own tab, so such a click is not written (B-34).
   */
  function leadsAway(element: Element): LeftOutReason | null {
    const anchor = element.closest('a');
    if (!anchor) return null;
    const href = anchor.getAttribute('href');
    // With no address, a click is the app's own code at work, such as opening a document: it
    // is written, and the tab it may open is closed on replay (B-61).
    if (href === null) return null;
    if ((anchor.getAttribute('target') ?? '').toLowerCase() === '_blank') return 'a link that opens a new tab';
    if (!href) return null;
    try {
      const url = new URL(href, location.href);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return url.origin !== location.origin ? 'a link to another site' : null;
    } catch {
      return null;
    }
  }

  /**
   * Enter or Space on something that is not a real button or link, such as a menu item built
   * from a list item. The browser makes no click for those: the app acts on the key itself.
   * So the key is what the person did, and it is written as the click it stands for.
   */
  function usedByKey(active: Element, screen: ScreenFacts): boolean {
    const tools = parts()?.tools;
    if (!tools) return false;
    const calendar = openCalendar();
    if (calendar?.contains(active)) {
      // A day picked with the keyboard is the step; moving around the calendar is not.
      const day = tools.dayCellOf(active);
      finishTyping();
      if (day && tools.isEnabled(day.cell)) dayPicked(day.cell, day.time, screen);
      return true;
    }
    const option = active.closest('[role="option"]');
    const list = option?.closest('[role="listbox"]');
    if (option && list && tools.isVisible(list)) {
      finishTyping();
      if (tools.isEnabled(option)) optionPicked(option, list, screen);
      return true;
    }
    // The browser clicks these itself when Enter or Space is pressed, and that click is heard.
    if (['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(active.tagName)) return false;
    const actor = actorOf(active);
    if (!actor || actor.element !== active || !tools.isEnabled(active)) return false;
    finishTyping();
    used(active, actor.kind, screen);
    return true;
  }

  function onPointerDown(event: Event): void {
    const both = parts();
    const target = targetOf(event);
    if (!both || !target || !event.isTrusted) return;
    both.tools.newPass();
    const open = pickerNow();
    if (open && pickerArea(open.dialog).contains(target)) return;
    // A press anywhere else ends the wait for a dialog from the dropdown pressed before.
    if (pickerPress && !pickerPress.owner.contains(target)) pickerPress = null;
    const field = dateFieldOf(target);
    if (field) {
      remember(field, 'date');
      return;
    }
    const actor = actorOf(target);
    if (!actor) return;
    // Material UI opens a dropdown when the mouse button goes down, before any click arrives.
    if (actor.kind === 'select' || actor.kind === 'autocomplete' || actor.kind === 'date') remember(actor.element, actor.kind);
  }

  function onClick(event: Event): void {
    const both = parts();
    const target = targetOf(event);
    if (!both || !target) return;
    const { api, tools } = both;
    if (target.matches('input[type="file"]')) {
      send({ type: 'chooser' });
      return;
    }
    // A click made by the app's own code is not something the person did.
    if (!event.isTrusted || madeByEnter(event, target)) return;
    tools.newPass();
    beforeClick(target);
    finishTyping();
    const screen = api.screen();

    // A click in the dialog a dropdown opened to pick from: an option picked is the step;
    // the search box, a group, the title, a close button or the backdrop are not (B-56).
    const open = pickerNow();
    if (open && pickerArea(open.dialog).contains(target)) {
      const item = open.dialog.contains(target) ? tools.pickerItemOf(target, open.dialog) : null;
      if (item && tools.isEnabled(item)) pickedInDialog(item, open);
      return;
    }
    // The click that ends a press on a dropdown lands on what holds both the dropdown and the
    // dialog it opened, when the dialog came up while the button was down: not a step.
    if (pickerPress && target.contains(pickerPress.owner) && target !== pickerPress.owner && !actorOf(target)) return;

    // First the calendar: its days may be the options of a list (B-35).
    const calendar = openCalendar();
    if (calendar) {
      const day = tools.dayCellOf(target);
      if (day) {
        if (tools.isEnabled(day.cell)) dayPicked(day.cell, day.time, screen);
        return;
      }
      // The arrows and the month and year dropdowns are part of picking the date.
      if (calendar.contains(target)) return;
    }

    const option = target.closest('[role="option"]');
    const list = option?.closest('[role="listbox"]');
    if (option && list && tools.isVisible(list)) {
      if (tools.isEnabled(option)) optionPicked(option, list, screen);
      return;
    }

    // A click on a date field's button or icon opens its calendar: the day picked is the step.
    const field = dateFieldOf(target);
    if (field) {
      remember(field, 'date');
      return;
    }

    const actor = actorOf(target);
    const label = target.closest('label') as HTMLLabelElement | null;
    // A click on a caption is passed on to its control, which then reports itself.
    if (label?.control && (!actor || actor.element === label.control || !label.contains(actor.element))) return;

    if (!actor) {
      // Clicking beside a dialog or a menu closes it, which Escape does too.
      const beside = target.matches('.MuiBackdrop-root, .MuiDialog-container, .MuiModal-backdrop');
      const menuOpen = Array.from(document.querySelectorAll('[role="menu"]')).some((menu) => tools.isVisible(menu));
      if (beside && (screen.dialog || menuOpen)) send({ type: 'key', screen, key: 'Escape', element: null });
      return;
    }

    used(actor.element, actor.kind, screen);
  }

  function onInput(event: Event): void {
    const both = parts();
    const target = targetOf(event);
    if (!both || !target) return;
    otherAction();
    // Typing in the search box of a dialog to pick from is part of picking (B-56).
    const open = pickerNow();
    if (open && pickerArea(open.dialog).contains(target)) return;
    const { api, tools } = both;
    const tag = target.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    if (tag === 'INPUT' && NO_TYPING.includes((target.getAttribute('type') ?? 'text').toLowerCase())) return;
    tools.newPass();
    // The boxes of a one-time password are one field: the first box stands for all of them.
    const group = tag === 'INPUT' ? tools.otpGroup(target as HTMLInputElement) : null;
    const field: Element = group?.[0] ?? target;
    const kind = tools.kindOf(field);
    if (!TYPING_KINDS.includes(kind)) return;
    if (typing && typing.field !== field) finishTyping();
    if (!typing) {
      const seen = see(field, 'type');
      if (!seen) return;
      typing = { field, seen, screen: api.screen(), timer: 0, sent: undefined };
    }
    if (kind === 'autocomplete') remember(field, 'autocomplete');
    // Read the text once the app has had its say: it may drop or reformat what was typed.
    window.clearTimeout(typing.timer);
    typing.timer = window.setTimeout(reportTyping, 0);
  }

  function onChange(event: Event): void {
    const both = parts();
    const target = targetOf(event);
    if (!both || !target) return;
    otherAction();
    const open = pickerNow();
    if (open && pickerArea(open.dialog).contains(target)) return;
    const { api, tools } = both;
    tools.newPass();
    if (target.tagName === 'SELECT') {
      finishTyping();
      const select = target as HTMLSelectElement;
      const seen = see(select, 'choose');
      const values = Array.from(select.options).map((entry) => entry.value);
      if (seen && select.selectedIndex >= 0) send({ type: 'chosen', screen: api.screen(), element: seen, option: optionSpec(values, select.selectedIndex) });
      return;
    }
    if (target.tagName !== 'INPUT') return;
    const input = target as HTMLInputElement;
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'checkbox') {
      finishTyping();
      const seen = see(input, 'check');
      if (seen) send({ type: 'checked', screen: api.screen(), element: seen, on: input.checked });
    } else if (type === 'radio') {
      finishTyping();
      if (input.checked) radioPicked(input, api.screen());
    } else if (type === 'file') {
      const seen = see(input, 'upload');
      if (seen && (input.files?.length ?? 0) > 0) send({ type: 'file', screen: api.screen(), element: seen });
    } else if (type === 'date') {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.value);
      const seen = see(input, 'date');
      if (match && seen) {
        finishTyping();
        send({ type: 'date', screen: api.screen(), element: seen, time: new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime() });
      }
    }
  }

  function onKeyDown(event: Event): void {
    const both = parts();
    const pressed = event as KeyboardEvent;
    if (!both || !pressed.isTrusted || pressed.repeat || pressed.ctrlKey || pressed.metaKey || pressed.altKey) return;
    if (pressed.isComposing) return;
    // Keys that only scroll (Page Down, End, the arrows outside a field) may be how the box was read.
    const focus = document.activeElement;
    if (pressed.key === 'Enter' || (focus !== null && ['INPUT', 'TEXTAREA', 'SELECT'].includes(focus.tagName))) otherAction();
    const { api, tools } = both;
    // Keys while a dialog to pick from is open: Enter or Space on an option picks it, the rest
    // (typing, arrows, Escape) is part of picking or gives it up (B-56). A real button or link
    // is left to the click the browser makes for it.
    const open = pickerNow();
    if (open) {
      const item = focus && (pressed.key === 'Enter' || pressed.key === ' ') ? tools.pickerItemOf(focus, open.dialog) : null;
      if (item && !['BUTTON', 'A'].includes(item.tagName) && tools.isEnabled(item)) pickedInDialog(item, open);
      return;
    }
    // The arrow keys open a dropdown too, which may bring up a dialog to pick from.
    if ((pressed.key === 'ArrowDown' || pressed.key === 'ArrowUp') && focus && tools.kindOf(focus) === 'select') remember(focus, 'select');
    if (pressed.key === 'Enter' || pressed.key === ' ') {
      tools.newPass();
      if (document.activeElement && usedByKey(document.activeElement, api.screen())) return;
    }
    if (!KEYS.includes(pressed.key)) return;
    tools.newPass();
    const screen = api.screen();
    if (pressed.key === 'Escape') {
      const menuOpen = Array.from(document.querySelectorAll('[role="menu"]')).some((menu) => tools.isVisible(menu));
      const popupOpen = openCalendar() !== null || Array.from(document.querySelectorAll('[role="listbox"]')).some((list) => tools.isVisible(list));
      // Escape that only closes a dropdown or a calendar undoes something that was never a step.
      if (!popupOpen && (screen.dialog || menuOpen)) {
        finishTyping();
        send({ type: 'key', screen, key: 'Escape', element: null });
      }
      return;
    }
    const active = document.activeElement;
    if (!active || active.tagName !== 'INPUT') return;
    const group = tools.otpGroup(active as HTMLInputElement);
    const field: Element = group?.[0] ?? active;
    const kind = tools.kindOf(field);
    if (!TYPING_KINDS.includes(kind)) return;
    // Arrow keys matter only where they move through a list of suggestions.
    if (pressed.key !== 'Enter' && kind !== 'autocomplete') return;
    finishTyping();
    if (pressed.key === 'Enter') enterIn = { time: performance.now(), field: active };
    const seen = see(field, 'any');
    if (seen) send({ type: 'key', screen, key: pressed.key, element: seen });
  }

  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('input', onInput, true);
  window.addEventListener('change', onChange, true);
  window.addEventListener('keydown', onKeyDown, true);
  // Scrolling a box does not bubble: it is heard on its way down to the box.
  document.addEventListener('scroll', onScroll, true);

  host.__autoexploreRecorder = {
    /** Sends whatever is still held back: the text of the field being typed in, and the screen. */
    flush(): void {
      finishScroll();
      finishTyping();
      reportScreen();
    },
  };
}
