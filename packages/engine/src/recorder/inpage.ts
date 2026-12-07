// The recorder's listener inside the page. It hears what the person does, works out what
// that was and which element it was done to, and sends one message per action to Node
// (docs/ARCHITECTURE.md, section 9). It never stops or changes an event.
//
// IMPORTANT: `recorderMain` is turned into text and injected into the page, after the core's
// page scripts. It must be self-contained: no imports other than types, nothing from the
// surrounding file. It builds on `window.__autoexplore` and `window.__autoexploreTools`.
import type { InPageApi, InPageTools, Kind, Purpose, ScreenFacts } from '../core/index.js';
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

  // ---------------------------------------------------------------- screens

  let lastScreen = '';

  function reportScreen(): void {
    const both = parts();
    if (!both || !document.body) return;
    const screen = both.api.screen();
    const key = `${screen.path}|${screen.dialog}|${screen.title}`;
    if (key === lastScreen) return;
    lastScreen = key;
    send({ type: 'screen', screen });
  }

  setInterval(() => {
    const both = parts();
    if (!both || !document.body) return;
    const state = both.api.state(null);
    if (state.loaded && !state.busy && state.quietMs >= QUIET_MS) reportScreen();
  }, 200);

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
    if ((anchor.getAttribute('target') ?? '').toLowerCase() === '_blank') return 'a link that opens a new tab';
    const href = anchor.getAttribute('href');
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
    finishTyping();
    const screen = api.screen();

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
    const { api, tools } = both;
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

  host.__autoexploreRecorder = {
    /** Sends whatever is still held back: the text of the field being typed in, and the screen. */
    flush(): void {
      finishTyping();
      reportScreen();
    },
  };
}
