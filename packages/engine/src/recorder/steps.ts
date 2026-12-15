// The step builder: turns the messages of the page listener into the steps of a journey
// (docs/ARCHITECTURE.md, section 9.2). Plain logic, no browser, so unit tests cover it.
import { slug, targetsToWrite, type ScreenFacts, type WrittenStep } from '../core/index.js';
import type { LeftOutReason, RecorderEvent, SeenElement } from './events.js';

export interface StepBuilderOptions {
  /** A journey gets `snapshot` after every `on screen` and at its end. A shared flow gets none. */
  kind: 'journey' | 'flow';
  writeFallbacks: 'when weak' | 'always';
  /** The name of the secret that holds exactly this text, such as `login.password`, if there is one. */
  secretNameFor(text: string): string | undefined;
  /** The name to write for a password that is in no secrets file. Default: `recorded.<field>`. */
  unknownPasswordName?: (field: string) => string;
  /** Today. Dates are written relative to it. */
  today?: () => Date;
  /**
   * A fixed name for a screen, such as "Home" for the app's home page. It wins over the
   * page's own heading, which on a home page is often a greeting with the person's name in it.
   */
  screenName?: (screen: ScreenFacts) => string | undefined;
  /** Told about every step once it will not change any more, and about later corrections. */
  onStep?: (change: 'added' | 'changed' | 'removed', step: WrittenStep, number: number) => void;
  /** Told about a click that is not written as a step, and why (B-34). */
  onLeftOut?: (why: LeftOutReason) => void;
}

/** A password that was typed and is not in the secrets file: the person has to add it. */
export interface MissingSecret {
  /** As written in the step, without `${}`: `recorded.new-password`. */
  name: string;
  /** The label of the field it was typed into. */
  field: string;
}

function screenKey(screen: ScreenFacts): string {
  const path = screen.path.replace(/\/+$/, '') || '/';
  return `${path}|${screen.dialog ? 'dialog' : 'page'}`;
}

function sameDay(a: Date, b: Date): number {
  // Counted on the calendar, so a change of clocks in between does not shift the answer.
  const dayOf = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((dayOf(a) - dayOf(b)) / 86_400_000);
}

/** How a `date:` line names a day: relative from today on, the day itself for the past. */
export function relativeDate(time: number, today: Date): string {
  const day = new Date(time);
  const ahead = sameDay(day, today);
  if (ahead === 0) return 'today';
  if (ahead === 1) return 'tomorrow';
  if (ahead > 1) return `in ${ahead} days`;
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

export class StepBuilder {
  readonly steps: WrittenStep[] = [];
  private readonly options: StepBuilderOptions;
  private screen: string | null = null;
  private lastScreen: ScreenFacts | null = null;
  /** The `fill` that further typing in the same field still changes, and what the field holds now. */
  private filling: { step: WrittenStep; element: SeenElement; value: string } | null = null;
  /**
   * The passwords typed in this recording that are in no secrets file, each with the name it
   * was given. Kept in memory only, so the same password typed twice gets the same name.
   */
  private readonly typedSecrets = new Map<string, MissingSecret>();
  /** The `on screen` step that may still get a better name: nothing was done on that screen yet. */
  private naming: WrittenStep | null = null;
  /** The element whose click opened the file window. An `upload` may use it as its target. */
  private chooserOpener: SeenElement | null = null;
  private lastClicked: SeenElement | null = null;

  constructor(options: StepBuilderOptions) {
    this.options = options;
  }

  /**
   * Says which screen the recording starts on, without writing a step for it. Used when the
   * steps before the recording already end there, and for a flow that may start anywhere.
   */
  startOn(screen: ScreenFacts): void {
    this.screen = screenKey(screen);
    this.lastScreen = screen;
  }

  private told(change: 'added' | 'changed' | 'removed', step: WrittenStep): void {
    this.options.onStep?.(change, step, this.steps.indexOf(step) + 1);
  }

  private add(step: WrittenStep, final = true): WrittenStep {
    this.steps.push(step);
    if (final) this.told('added', step);
    return step;
  }

  /**
   * The typing in a field is over. Only now is it known what was typed: while the keys go
   * down, the field holds the first letters of a password, not the password.
   */
  private closeFill(): void {
    const filling = this.filling;
    this.filling = null;
    if (!filling) return;
    if (filling.value === '') {
      // The field was emptied: that is `clear`, which needs no value.
      filling.step.command = 'clear';
      filling.step.details = {};
    } else {
      filling.step.details = { with: this.written(filling.value, filling.element) };
    }
    this.told('added', filling.step);
  }

  private targets(element: SeenElement): string[] {
    return targetsToWrite(element, this.options.writeFallbacks);
  }

  /** The words after `on screen:`. Only a label for people: the check itself uses the route. */
  private nameOf(screen: ScreenFacts): string {
    const fixed = this.options.screenName?.(screen);
    if (fixed) return fixed;
    return screen.title !== '' ? screen.title : screen.dialog ? 'Dialog' : screen.path;
  }

  private enter(screen: ScreenFacts): void {
    const key = screenKey(screen);
    this.lastScreen = screen;
    if (key === this.screen) {
      // Same screen. A page that loads late shows its own heading only now: take it.
      const name = this.nameOf(screen);
      if (this.naming && screen.title !== '' && this.naming.name !== name) {
        this.naming.name = name;
        this.told('changed', this.naming);
      }
      return;
    }
    this.closeFill();
    this.screen = key;
    this.naming = this.add({ command: 'on screen', name: this.nameOf(screen), targets: screen.dialog ? ['dialog'] : [], details: screen.dialog ? {} : { route: screen.path } });
    if (this.options.kind === 'journey') this.add({ command: 'snapshot', name: '', targets: [], details: {} });
  }

  /** What to write after `with:` for a typed text. A secret is never written as typed. */
  private written(value: string, element: SeenElement): string {
    const known = this.options.secretNameFor(value);
    if (known) return `\${${known}}`;
    if (!element.secret) return value;
    const before = this.typedSecrets.get(value);
    if (before) return `\${${before.name}}`;
    const field = slug(element.label) || 'password';
    const wanted = this.options.unknownPasswordName?.(field) ?? `recorded.${field}`;
    // Two different passwords typed into fields of the same name must not share a name.
    const taken = new Set(Array.from(this.typedSecrets.values(), (missing) => missing.name));
    let name = wanted;
    for (let count = 2; taken.has(name); count += 1) name = `${wanted}-${count}`;
    this.typedSecrets.set(value, { name, field: element.label });
    return `\${${name}}`;
  }

  /** The passwords the person still has to add to the secrets file, in the order they were typed. */
  get missingSecrets(): MissingSecret[] {
    return Array.from(this.typedSecrets.values());
  }

  push(event: RecorderEvent): void {
    if (event.type === 'chooser') {
      // The click that opened the file window is not a step: a replay attaches the file directly.
      const last = this.steps[this.steps.length - 1];
      if (last && last.command === 'click' && this.lastClicked) {
        this.chooserOpener = this.lastClicked;
        this.steps.pop();
        this.options.onStep?.('removed', last, this.steps.length + 1);
      }
      return;
    }
    this.enter(event.screen);
    if (event.type === 'screen') return;
    if (event.type === 'left out') {
      this.closeFill();
      this.options.onLeftOut?.(event.why);
      return;
    }
    // Something is being done on this screen, so its name is settled.
    this.naming = null;

    if (event.type === 'typed') {
      if (this.filling && this.filling.element.id === event.element.id) {
        this.filling.value = event.value;
        return;
      }
      this.closeFill();
      // What goes after `with:` is written when the typing is over.
      const step = this.add({ command: 'fill', name: event.element.label, targets: this.targets(event.element), details: {} }, false);
      this.filling = { step, element: event.element, value: event.value };
      return;
    }

    this.closeFill();
    switch (event.type) {
      case 'click':
        this.lastClicked = event.element;
        this.add({ command: 'click', name: event.element.label, targets: this.targets(event.element), details: {} });
        return;
      case 'chosen': {
        // From a dialog to pick from, the option may be named by its words instead (B-56).
        const details: Record<string, string> = {};
        if (event.search !== undefined) details['search'] = event.search;
        if (event.option !== undefined) details['option'] = event.option;
        this.add({ command: 'select', name: event.element.label, targets: this.targets(event.element), details });
        return;
      }
      case 'date': {
        const date = relativeDate(event.time, this.options.today?.() ?? new Date());
        const last = this.steps[this.steps.length - 1];
        const targets = this.targets(event.element);
        // A second pick in the same calendar corrects the first.
        if (last && last.command === 'pick date' && last.targets.join('|') === targets.join('|')) {
          last.details = { date };
          this.told('changed', last);
          return;
        }
        this.add({ command: 'pick date', name: event.element.label, targets, details: { date } });
        return;
      }
      case 'checked':
        this.add({ command: event.on ? 'check' : 'uncheck', name: event.element.label, targets: this.targets(event.element), details: {} });
        return;
      case 'file': {
        // A hidden file input with no test id or name is best reached through the button that opens it.
        const own = this.targets(event.element);
        const opener = this.chooserOpener;
        this.chooserOpener = null;
        const weak = event.element.targets.length === 0 || !/^(testid|id|name)=/.test(own[0] ?? '');
        const from = weak && opener && this.targets(opener).length > 0 ? opener : event.element;
        this.add({ command: 'upload', name: from.label, targets: this.targets(from), details: {} });
        return;
      }
      case 'key':
        this.add({ command: 'press', name: event.key, targets: event.element ? this.targets(event.element) : [], details: {} });
        return;
      case 'scrolled': {
        // A box that had to be read to its end before something turned on (B-55).
        const targets = event.element ? this.targets(event.element) : [];
        const last = this.steps[this.steps.length - 1];
        if (last && last.command === 'scroll to the bottom' && last.targets.join('|') === targets.join('|')) return;
        this.add({ command: 'scroll to the bottom', name: this.nameOf(event.screen), targets, details: {} });
        return;
      }
    }
  }

  /** Ends the recording and returns the steps. `screen` is the screen the page is on at the end, when it is known. */
  finish(screen?: ScreenFacts): WrittenStep[] {
    this.closeFill();
    if (screen) this.enter(screen);
    const last = this.steps[this.steps.length - 1];
    if (!last || !this.hasActions) return this.steps;
    if (this.options.kind === 'journey' && last.command !== 'snapshot') {
      this.add({ command: 'snapshot', name: '', targets: [], details: {} });
    }
    if (this.options.kind === 'flow' && last.command !== 'on screen' && this.lastScreen) {
      // A flow ends by checking where it has led, so a flow that leads nowhere fails early.
      const end = this.lastScreen;
      this.add({ command: 'on screen', name: this.nameOf(end), targets: end.dialog ? ['dialog'] : [], details: end.dialog ? {} : { route: end.path } });
    }
    return this.steps;
  }

  /** True when the person has done something, apart from arriving on screens. */
  get hasActions(): boolean {
    return this.steps.some((step) => step.command !== 'on screen' && step.command !== 'snapshot');
  }
}
