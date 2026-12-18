// Types shared by the script that runs inside the page (script.ts) and the code that calls it
// from Node (bridge.ts). Only types live here, so the page script stays free of imports.
import type { Segment } from '../selectors/grammar.js';
import type { Kind } from '../selectors/kinds.js';

export interface InPageOptions {
  /** Attribute names that hold a test id, from the config. */
  testIdAttributes: string[];
  /** Extra targets that mean "still loading", from the config, already parsed. */
  busyIndicators: Segment[][];
}

/**
 * What a step wants to do with the element. It decides how a target that lands near the
 * element is corrected: a `span` inside a button becomes the button, a field wrapper becomes
 * its input.
 */
export type Purpose =
  /** Use the element exactly as found. */
  | 'any'
  /** Click it: the nearest clickable ancestor is used when the element itself is not clickable. */
  | 'click'
  /** Type into it. */
  | 'type'
  /** Pick an option from it. */
  | 'choose'
  /** Switch it on or off. */
  | 'check'
  /** Pick a date in it. */
  | 'date'
  /** Attach a file to it. */
  | 'upload'
  /** Any form field: for checks such as `expect value`. */
  | 'field';

export interface ElementInfo {
  kind: Kind | null;
  tag: string;
  inputType: string | null;
  visible: boolean;
  enabled: boolean;
  checked: boolean;
  /** The value a field holds. Null for things that hold none. */
  value: string | null;
  /** True when the app marks the field as invalid. */
  invalid: boolean;
}

export type ResolveResult =
  | { status: 'one'; ref: number; info: ElementInfo }
  /** Nothing, or more than one element, matched. `at` is the part of the target that failed, from 0. */
  | { status: 'none' | 'many'; at: number; count: number }
  /** Found, but it is not something the step can act on. */
  | { status: 'wrong kind'; kind: Kind | null; tag: string }
  | { status: 'invalid'; message: string };

export interface PageState {
  /** Milliseconds since the page last changed. */
  quietMs: number;
  /** True while a loading indicator is visible. */
  busy: boolean;
  /** True when the content differs from the moment `mark()` was called, or the document was replaced. */
  changed: boolean;
  /** True when the document has finished loading. */
  loaded: boolean;
  path: string;
}

export interface OptionInfo {
  ref: number;
  /** The untranslated value of the option, when the app exposes one. */
  value: string | null;
  enabled: boolean;
  selected: boolean;
}

/** An option of a dialog that a dropdown opens to pick from (B-56). */
export interface PickerOption extends OptionInfo {
  /** The words the option shows, spaces tidied: its first line. Read too when it sits in a closed group. */
  text: string;
  /** False when the option sits in a closed group (an accordion that is shut). */
  shown: boolean;
}

/** A dialog that a dropdown opened instead of a list (B-56). */
export interface PickerInfo {
  dialog: number;
  /** The dialog's search box, when it has one: its first text box. */
  search: number | null;
  /** Every option of the dialog in page order, those in closed groups too. */
  options: PickerOption[];
}

export interface CalendarInfo {
  /** Day buttons that can be seen right now, with the day each stands for (local midnight, ms). */
  days: Array<{ ref: number; time: number; enabled: boolean }>;
  previous: number | null;
  next: number | null;
}

export interface InvalidField {
  /** A text-free way to name the field: `testid=...`, `name=...` or `textbox[2]`. */
  target: string;
  kind: Kind | null;
}

export interface PageFacts {
  react: boolean;
  materialUi: boolean;
  /** How many elements of each kind are visible. */
  kinds: Record<string, number>;
  /** Clickable things recognised only by a click handler or a pointer cursor. */
  unclassified: number;
  interactive: number;
  withTestId: number;
  emptyTestIds: number;
  duplicateTestIds: string[];
  /** File names of the scripts the page loaded, without addresses or parameters. */
  scripts: string[];
}

/** What the tool would write for one element: its kind, a label for people, and its targets. */
export interface ElementDescription {
  kind: Kind | null;
  /** A label for people. Never used to find anything. */
  label: string;
  /** Text-free targets, best first. Each one was tried on the page and finds exactly this element. */
  targets: Segment[][];
  /** The `text=` target, when the element's own visible text finds exactly this element. */
  text: Segment[] | null;
  /** True when the element, or the field it belongs to, takes a password. */
  secret: boolean;
}

/** The screen a page is showing, as far as the address and an open dialog tell. */
export interface ScreenFacts {
  /** Path of the address, without parameters. */
  path: string;
  /** True when a dialog is open. A calendar or a dropdown list is not a dialog here. */
  dialog: boolean;
  /** The main heading of the page or dialog, as a label for people. */
  title: string;
}

/**
 * Helpers of the base page script (script.ts) that the other page scripts build on:
 * ladder.ts, probe.ts and the recorder's listener. They exist only inside the page.
 */
export interface InPageTools {
  options: InPageOptions;
  newPass(): void;
  keep(element: Element): number;
  kindOf(element: Element): Kind | null;
  isVisible(element: Element): boolean;
  isEnabled(element: Element): boolean;
  /** True when the app marks the field, or the form control around it, as invalid. */
  isInvalid(element: Element): boolean;
  isChecked(element: Element): boolean;
  shownText(element: Element): string;
  stableClasses(element: Element | null | undefined): string;
  testIdOf(element: Element): string | null;
  looksGenerated(value: string): boolean;
  elementsOfKind(scope: Element, kind: Kind): Element[];
  /** The element a target leads to for a purpose, or null when it does not lead to exactly one. */
  resolveElement(segments: Segment[], purpose: Purpose): Element | null;
  /** The address a link leads to, when it has one and it stays inside the app. */
  linkPath(anchor: HTMLAnchorElement): string | null;
  /** All boxes of the one-time password an input belongs to, or null for a normal field. */
  otpGroup(input: HTMLInputElement): HTMLInputElement[] | null;
  /** The button that opens the calendar of a date field. */
  calendarButtonOf(field: Element): Element | null;
  /** The visible days of an open calendar inside `scope` (the page when left out), each with its day as local midnight in ms (B-35). */
  calendarCells(scope?: ParentNode): Array<{ cell: Element; time: number }>;
  /** The day of the open calendar that this element is or is inside, or null. */
  dayCellOf(element: Element): { cell: Element; time: number } | null;
  /** True when the element holds an open calendar. A calendar is part of a field, never a dialog of its own. */
  holdsCalendar(element: Element): boolean;
  /** True when React holds a click handler for the element, or it shows a pointer cursor of its own. */
  reactsToClicks(element: Element): boolean;
  valueOf(element: Element): string | null;
  /** The part of the page that belongs to the current screen. */
  contentRoot(): Element | null;
  /** The box that scrolls this element: itself when it scrolls, else the nearest one around it, else the page (B-55). */
  scrollBoxOf(element: Element): Element | null;
  /** True when the box (or the page's scroller) shows the end of its content. */
  atEnd(box: Element): boolean;
  /**
   * The dialog a dropdown opened instead of a list (B-56): the open dialog on top, when it does
   * not hold the field and holds options. Null when there is none.
   */
  pickerDialogOf(field: Element): Element | null;
  /** The option of that dialog that holds this element, if any. */
  pickerItemOf(element: Element, dialog: Element): Element | null;
}

/** How one element is built, with nothing of what it shows (for `probe`). */
export interface ProbeNode {
  tag: string;
  role: string | null;
  /** `Mui*` class names, and the app's own when they were asked for. Generated names are never listed. */
  classes: string[];
  /** How many of the app's own class names were left out. */
  hiddenClasses: number;
  /**
   * Attribute names. `value` is set only for state attributes whose values are technical
   * words (`aria-expanded=false`). For every other attribute `shape` says what its value
   * looks like (`digits(13)`, `text(8)`) and the value itself never leaves the page.
   */
  attributes: Array<{ name: string; value?: string; shape?: string }>;
}

export interface ProbeElement {
  kind: Kind | null;
  node: ProbeNode;
  /** Up to three elements around it, nearest first. */
  wrappers: ProbeNode[];
  /** The sort of target the tool would write: `test id`, `id`, `name`, `attribute`, `position` or `none`. */
  target: string;
  enabled: boolean;
  /** Findings for kinds that need special handling, such as "calendar button: found". */
  checks: string[];
  /** Other elements that belong to it, such as the button that opens a date field's calendar. */
  parts: Array<{ what: string; node: ProbeNode }>;
  /**
   * For a list or grid the tool gives no kind: what is built the same way most often inside it
   * (its items), with how many there are and how many react to clicks. Up to two shapes.
   */
  holds?: ProbeRepeated[];
}

/** Elements built the same way inside a part of the page, such as the options of a list or the days of a calendar. */
export interface ProbeRepeated {
  node: ProbeNode;
  count: number;
  /** How many of them react to clicks: a click handler of their own, or a pointer cursor. */
  reacting: number;
}

export interface ProbeRequest {
  /** Describe only this kind. */
  only: Kind | null;
  /** List the app's own class names too. */
  ownClasses: boolean;
}

export interface ProbeFacts {
  path: string;
  page: PageFacts;
  /** True when React's click handlers can be read from the elements. */
  handlersReadable: boolean;
  dialogs: number;
  forms: number;
  busy: boolean;
  blank: boolean;
  /** Elements a person can use, in page order. */
  elements: ProbeElement[];
  /** Things that look like a field or a control and that the tool gives no kind. */
  unknown: ProbeElement[];
}

/** What appeared on the page since `probeMark()`: the popup of a dropdown or a date picker. */
export interface ProbePopup {
  /** The new parts of the page, outermost first. Empty when nothing appeared. */
  roots: Array<{
    /** The chain of elements from the new part down to the one that holds its content. */
    chain: ProbeNode[];
    /** The element built the same way most often inside it, such as an option or a day, with how many there are. */
    repeated: ProbeRepeated | null;
  }>;
}

export interface InPageApi {
  resolve(segments: Segment[], purpose: Purpose): ResolveResult;
  /** Number of visible elements a target matches, without asking for exactly one. */
  count(segments: Segment[]): number;
  element(ref: number): Element | null;
  info(ref: number): ElementInfo | null;
  explain(segments: Segment[], at: number): string;
  mark(): string;
  state(markId: string | null): PageState;
  isBlank(): boolean;
  invalidFields(): InvalidField[];
  otpBoxes(ref: number): number[];
  listboxOptions(ref: number): OptionInfo[] | null;
  radioGroup(ref: number): OptionInfo[];
  calendarButton(ref: number): number | null;
  calendar(): CalendarInfo | null;
  fileInput(ref: number): number | null;
  /** Covers the given elements with flat boxes, so a picture leaves their content out. */
  maskOn(refs: number[]): void;
  maskOff(): void;
  facts(): PageFacts;
  /**
   * How many boxes are not scrolled to their end (B-55). For a reference: the box that scrolls
   * that element. For null: every box of the screen (the open dialog's, else the page's outside
   * header, menu and footer), and the page itself when `pageToo` and no dialog is open.
   */
  unread(ref: number | null, pageToo: boolean): number;
  /** Scrolls the same boxes (the page too, for null) to their end at once. Returns how many moved. */
  scrollToEnd(ref: number | null): number;
  /**
   * The dialog this dropdown opened instead of a list, with its search box and options (B-56):
   * the open dialog on top, when it does not hold the dropdown. Null when none is open. It is a
   * dialog to pick from only when it holds options; a search may leave it with none.
   */
  pickerOptions(ref: number): PickerInfo | null;
  /** The control that opens the closed group holding this option. Null when no closed group holds it. */
  groupOpener(ref: number): number | null;
  /** A button that closes the dialog over the dropdown without a pick: one named close or cancel, or the icon button of its title. */
  pickerCloser(ref: number): number | null;
  /**
   * Kind, label and checked targets of an element (ladder.ts). From Node the element is named
   * by its reference; code inside the page passes the element itself.
   */
  describe(element: Element | number, purpose: Purpose): ElementDescription | null;
  /** The screen the page is showing (ladder.ts). */
  screen(): ScreenFacts;
  /** How the page is built, with none of its content (probe.ts). */
  probe(request: ProbeRequest): ProbeFacts;
  /** Remembers what is on the page now, so `probeNew` can say what appeared afterwards (probe.ts). */
  probeMark(): void;
  probeNew(request: ProbeRequest): ProbePopup;
  /** True when everything `probeNew` reported last is gone from the page again (probe.ts). */
  probeClosed(): boolean;
}
