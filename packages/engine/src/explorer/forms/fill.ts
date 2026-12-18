// Fills one form (docs/ARCHITECTURE.md, 7.14): every field gets a value from the rules, each as
// a runner step so it is exactly what a journey replays; dropdowns and radio groups are probed
// for variants the first time; flagged fields go down the ladder. Pressing the main button and
// judging the result is the crawl's part, because it records where the press led.
//
// This folder imports only the core and the runner, so the guide compiler can use it too.
import type { DataRule, WrittenStep } from '../../core/index.js';
import type { ElementDescription } from '../../core/inpage/types.js';
import type { FormDocument, FormField, FormLook } from './inpage.js';
import { formShape, groupByShape, spreadPositions, variantsOf, type ChoiceDecision, type ProbedOption } from './shapes.js';
import { choiceValue, DATE_LADDER, firstChoice, ladderFor, optionLadder, seededPosition, type Choice, type ChoiceContext, type ChoiceSource } from './values.js';

export interface FillDeps {
  /** Runs one step as a journey would. */
  runStep(step: WrittenStep): Promise<{ ok: true } | { ok: false; message: string }>;
  /** Reads the form on screen. Null when no form region can be read. */
  readForm(): Promise<FormLook | null>;
  /** Opens a dropdown or autocomplete, counts its options and closes it again. Null when it does not open. */
  countOptions(field: FormField, target: string): Promise<OptionCount | null>;
  /** Turns a field's description, or a document link's, into the targets a step writes, best first. */
  targetsOf(field: FormField | FormDocument): string[];
  /** False when the do-not-click list names a document link (B-61). */
  mayClick(description: ElementDescription): boolean;
}

export interface FillSettings {
  /** The screen's name, as rules for one screen name it. */
  screen: string;
  /** The screen's id: with the field, the key of a seeded pick. */
  screenId: string;
  rules: readonly DataRule[];
  otp: string;
  uploadFile: string;
  randomSeed: number;
  optionsToTry: number;
  pickOneAtRandom: readonly string[];
  tryEveryOption: readonly string[];
  /** What earlier fills of this form decided about its dropdowns and radio groups. */
  decisions: readonly ChoiceDecision[];
  /** The variant to fill: this option in this field. */
  variant?: { field: string; option: string };
  /** Values a person gave for this form, by field identity: never replaced by the ladder. */
  given?: ReadonlyMap<string, Choice>;
}

/** The options of a list: how many, and the positions (from 1) that cannot be picked, such as group headings. */
export interface OptionCount {
  total: number;
  disabled: number[];
}

/** The positions of a list that can be picked, in order. */
export function usablePositions(count: OptionCount): number[] {
  const disabled = new Set(count.disabled);
  return Array.from({ length: count.total }, (_unused, index) => index + 1).filter((position) => !disabled.has(position));
}

/** What happened to one field: the values tried and refused, for the stuck queue. */
export interface FieldRecord {
  label: string;
  kind: string;
  tried: string[];
  source: ChoiceSource;
}

const plain = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Who a field is from one reading of the form to the next. Targets by position can shift when a
 * field appears above, so the identity is the kind, the app's own ids and the label, with a
 * count for fields that share them.
 */
export function identities(fields: readonly FormField[]): string[] {
  const seen = new Map<string, number>();
  return fields.map((field) => {
    const base = [field.kind, field.ids.testId ?? '', field.ids.name ?? '', field.ids.id ?? '', plain(field.description.label)].join('|');
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  });
}

const LIST_KINDS = new Set(['select', 'radio', 'autocomplete']);
/** The identity of a `scroll to the bottom` step among the steps done: it belongs to no field (B-55). */
const SCROLLED = '(scroll to the bottom)';
/** The identities of the clicks that opened documents begin with this: they belong to no field (B-61). */
const OPENED = '(opened) ';
/** True for the steps done that belong to no field, which the form's fields cannot drop. */
const ownStep = (identity: string): boolean => identity === SCROLLED || identity.startsWith(OPENED);

export class FormFiller {
  private readonly deps: FillDeps;
  private readonly settings: FillSettings;
  private readonly context: ChoiceContext;
  /** Steps done, in order, with the field each one was for. Superseded ones are dropped at the end. */
  private readonly done: Array<{ identity: string; step: WrittenStep }> = [];
  private readonly handled = new Set<string>();
  private readonly records = new Map<string, FieldRecord>();
  private readonly decisions: ChoiceDecision[];
  /** Fields whose value the ladder may not change. */
  private readonly fixed = new Set<string>();
  /** The lists counted so far, by field: what the ladder may pick from. */
  private readonly lists = new Map<string, OptionCount>();
  /** Decisions made by this fill, not known before. */
  readonly newDecisions: ChoiceDecision[] = [];
  /** The form as last read. */
  look: FormLook | null = null;

  constructor(deps: FillDeps, settings: FillSettings) {
    this.deps = deps;
    this.settings = settings;
    this.context = { screen: settings.screen, rules: settings.rules, otp: settings.otp, uploadFile: settings.uploadFile };
    this.decisions = [...settings.decisions];
  }

  private async read(): Promise<{ look: FormLook; ids: string[] } | null> {
    const look = await this.deps.readForm();
    this.look = look;
    return look ? { look, ids: identities(look.fields) } : null;
  }

  private record(identity: string, field: FormField, value: string, source: ChoiceSource): void {
    const known = this.records.get(identity);
    if (known) {
      if (!known.tried.includes(value)) known.tried.push(value);
      known.source = source;
    } else {
      this.records.set(identity, { label: field.description.label, kind: field.kind, tried: [value], source });
    }
  }

  private stepFor(field: FormField, choice: Choice): WrittenStep | null {
    const targets = this.deps.targetsOf(field);
    if (targets.length === 0) return null;
    const details: Record<string, string> = {};
    if (choice.detail) details[choice.detail.key] = choice.detail.value;
    return { command: choice.command, name: field.description.label, targets, details };
  }

  /** Does one choice as a step. True when the step passed. */
  private async apply(identity: string, field: FormField, choice: Choice): Promise<boolean> {
    const step = this.stepFor(field, choice);
    if (!step) return false;
    this.record(identity, field, choiceValue(choice), choice.source);
    if (choice.source === 'screen rule' || choice.source === 'person') this.fixed.add(identity);
    const result = await this.deps.runStep(step);
    if (!result.ok) return false;
    this.done.push({ identity, step });
    return true;
  }

  private isDataList(field: FormField): boolean {
    if (field.kind === 'autocomplete') return true;
    const label = plain(field.description.label);
    return this.settings.pickOneAtRandom.some((entry) => plain(entry) === label);
  }

  /** Counts a list's options once: the positions that can be picked are kept for the ladder. */
  private async optionCount(identity: string, field: FormField): Promise<OptionCount | null> {
    const known = this.lists.get(identity);
    if (known) return known;
    const target = this.deps.targetsOf(field)[0];
    let count = target ? await this.deps.countOptions(field, target) : null;
    if (count === null && field.kind === 'radio' && field.options !== null) count = { total: field.options, disabled: [] };
    if (count !== null) this.lists.set(identity, count);
    return count;
  }

  /** The positions of a field's list that can be picked, when its list was counted. */
  private usable(identity: string): number[] | null {
    const count = this.lists.get(identity);
    return count ? usablePositions(count) : null;
  }

  /**
   * A dropdown or radio group seen for the first time: pick each option (spread over at most
   * `options to try`), read the form after each, and group the options by the fields they show.
   */
  private async probe(identity: string, field: FormField): Promise<ChoiceDecision | null> {
    const count = await this.optionCount(identity, field);
    if (count === null) return null;
    const total = count.total;
    // Group headings and disabled options cannot be picked, so they are never probed (B-42).
    const usable = usablePositions(count);
    if (usable.length < 2) return null;
    const label = plain(field.description.label);
    const everyOption = this.settings.tryEveryOption.some((entry) => plain(entry) === label);
    const probed: ProbedOption[] = [];
    for (const index of spreadPositions(usable.length, this.settings.optionsToTry)) {
      const position = usable[index - 1] as number;
      const step = this.stepFor(field, { command: 'select', detail: { key: 'option', value: String(position) }, source: 'kind' });
      if (!step) return null;
      const result = await this.deps.runStep(step);
      if (!result.ok) continue;
      const again = await this.read();
      if (!again) return null;
      const self = again.look.fields[again.ids.indexOf(identity)];
      // A field that only becomes required (Payee city, for one bank country) makes another shape too.
      probed.push({ position, shape: formShape(again.look.fields.map((other, index) => `${other.kind}:${again.ids[index]}${other.required ? ':required' : ''}`)), shown: self?.shown ?? null });
    }
    if (probed.length === 0) return null;
    const treatment: ChoiceDecision['treatment'] = everyOption ? 'every option' : 'shapes';
    const groups = groupByShape(probed);
    const names: Record<string, string> = {};
    for (const option of probed) if (option.shown) names[String(option.position)] = option.shown;
    const decision: ChoiceDecision = { label: field.description.label, kind: field.kind, options: total, treatment, groups, variants: variantsOf(treatment, groups), names };
    this.decisions.push(decision);
    this.newDecisions.push(decision);
    return decision;
  }

  private decisionFor(field: FormField): ChoiceDecision | undefined {
    const label = plain(field.description.label);
    return this.decisions.find((decision) => plain(decision.label) === label && decision.kind === field.kind);
  }

  /** Handles one field the first time it is met. */
  private async handle(identity: string, field: FormField): Promise<void> {
    const given = this.settings.given?.get(identity);
    if (given) {
      await this.apply(identity, field, given);
      return;
    }
    const variant = this.settings.variant?.field === identity ? this.settings.variant : undefined;
    if (variant) {
      await this.apply(identity, field, { command: 'select', detail: { key: 'option', value: variant.option }, source: 'kind' });
      return;
    }
    if (LIST_KINDS.has(field.kind) && field.enabled && !field.readOnly) {
      const ruled = firstChoice(field, this.context);
      if (ruled && ruled.source !== 'kind') {
        await this.apply(identity, field, ruled);
        return;
      }
      if (this.isDataList(field)) {
        const count = await this.optionCount(identity, field);
        // The seeded pick is made among the options that can be picked, never a group heading (B-42).
        const usable = count ? usablePositions(count) : [];
        const position = usable[seededPosition(this.settings.randomSeed, `${this.settings.screenId}|${identity}`, Math.max(usable.length, 1)) - 1] ?? 1;
        if (!this.decisionFor(field) && count !== null) {
          const decision: ChoiceDecision = { label: field.description.label, kind: field.kind, options: count.total, treatment: 'data list', groups: [[position]], variants: [] };
          this.decisions.push(decision);
          this.newDecisions.push(decision);
        }
        if (!field.filled || field.invalid || field.kind === 'autocomplete') {
          await this.apply(identity, field, { command: 'select', detail: { key: 'option', value: String(position) }, source: 'kind' });
        }
        return;
      }
      const decision = this.decisionFor(field) ?? (field.kind !== 'autocomplete' ? await this.probe(identity, field) : null);
      if (decision) {
        const main = decision.variants[0] ?? decision.groups[0]?.[0] ?? this.usable(identity)?.[0] ?? 1;
        await this.apply(identity, field, { command: 'select', detail: { key: 'option', value: String(main) }, source: 'kind' });
        return;
      }
    }
    // A list with fewer than two options to pick: its first one that can be picked.
    const choice = firstChoice(field, this.context, LIST_KINDS.has(field.kind) ? (this.usable(identity)?.[0] ?? null) : null);
    if (!choice) return;
    const passed = await this.apply(identity, field, choice);
    if (!passed && field.kind === 'date') {
      // A day the calendar does not allow: the next relative dates.
      for (const date of DATE_LADDER) {
        if (date === choice.detail?.value) continue;
        if (await this.apply(identity, field, { command: 'pick date', detail: { key: 'date', value: date }, source: 'ladder' })) break;
      }
    }
  }

  /**
   * Fills the form: every field the rules say to touch, new fields as they appear, then what a
   * form that is still not ready needs (a box to tick, a change to save). False when no form
   * could be read.
   */
  async fill(): Promise<boolean> {
    let current = await this.read();
    if (!current) return false;
    current = await this.readToTheEnd(current);
    if (!current) return false;
    current = await this.openDocuments(current);
    if (!current) return false;
    for (let turn = 0; turn < 60; turn += 1) {
      const index = current.ids.findIndex((identity) => !this.handled.has(identity));
      if (index < 0) break;
      const identity = current.ids[index] as string;
      this.handled.add(identity);
      await this.handle(identity, current.look.fields[index] as FormField);
      const again = await this.read();
      if (!again) return false;
      current = again;
    }
    await this.readyUp();
    return true;
  }

  /**
   * A box of text not read to its end may keep the main button or fields off, such as terms
   * and conditions above Accept (B-55). It is scrolled to its end before anything else, and
   * the step is kept only when that turned something on.
   */
  private async readToTheEnd(current: { look: FormLook; ids: string[] }): Promise<{ look: FormLook; ids: string[] } | null> {
    if (current.look.unread !== true) return current;
    const turnedOn = (look: FormLook): number => look.fields.filter((field) => field.enabled).length + (look.main?.enabled ? 1 : 0);
    const before = turnedOn(current.look);
    const step: WrittenStep = { command: 'scroll to the bottom', name: this.settings.screen, targets: [], details: {} };
    const result = await this.deps.runStep(step);
    const after = await this.read();
    if (result.ok && after && turnedOn(after.look) > before) this.done.push({ identity: SCROLLED, step });
    return after;
  }

  /**
   * A form with no fields whose main button is off, and links on it that lead to no other page,
   * such as terms in PDFs a person must open before Continue (B-61). Each link is clicked once,
   * in page order; a tab one opens is closed by the session. The clicks are kept only when they
   * turned something on.
   */
  private async openDocuments(current: { look: FormLook; ids: string[] }): Promise<{ look: FormLook; ids: string[] } | null> {
    const documents = current.look.documents ?? [];
    if (current.look.fields.length > 0 || !current.look.main || current.look.main.enabled || documents.length === 0) return current;
    const turnedOn = (look: FormLook): number => look.fields.filter((field) => field.enabled).length + (look.main?.enabled ? 1 : 0);
    const before = turnedOn(current.look);
    const opened: Array<{ identity: string; step: WrittenStep }> = [];
    for (const [index, document] of documents.entries()) {
      if (!this.deps.mayClick(document.description)) continue;
      const targets = this.deps.targetsOf(document);
      if (targets.length === 0) continue;
      const step: WrittenStep = { command: 'click', name: document.description.label, targets, details: {} };
      const result = await this.deps.runStep(step);
      if (result.ok) opened.push({ identity: `${OPENED}${index + 1}`, step });
      // A link that opened a dialog, or left the page, ends the round: what shows now is read as it is.
      const now = await this.read();
      if (!now || now.look.region !== current.look.region || !now.look.main) return now;
    }
    const after = await this.read();
    if (after && turnedOn(after.look) > before) this.done.push(...opened);
    return after;
  }

  /** The main button is still disabled and nothing is flagged: tick boxes, then make one change. */
  private async readyUp(): Promise<void> {
    let current = await this.read();
    if (!current || !current.look.main || current.look.main.enabled || current.look.fields.some((field) => field.invalid)) return;
    for (let index = 0; index < current.look.fields.length; index += 1) {
      const field = current.look.fields[index] as FormField;
      if ((field.kind !== 'checkbox' && field.kind !== 'switch') || field.filled || !field.enabled) continue;
      await this.apply(current.ids[index] as string, field, { command: 'check', detail: null, source: 'kind' });
      current = await this.read();
      if (!current || !current.look.main || current.look.main.enabled) return;
    }
    // A form that saves only a change: change the first value the rules do not fix.
    for (let index = 0; index < current.look.fields.length; index += 1) {
      const field = current.look.fields[index] as FormField;
      const identity = current.ids[index] as string;
      if (!field.enabled || field.readOnly || this.fixed.has(identity)) continue;
      if (field.kind === 'select' || field.kind === 'radio') {
        const usable = this.usable(identity) ?? (field.options !== null ? Array.from({ length: field.options }, (_unused, at) => at + 1) : [1, 2]);
        const next = usable.find((position) => position !== (field.chosen ?? 1));
        if (next === undefined) continue;
        await this.apply(identity, field, { command: 'select', detail: { key: 'option', value: String(next) }, source: 'ladder' });
        return;
      }
      if (field.kind === 'textbox' && !firstChoice({ ...field, filled: false }, this.context)?.source.includes('rule')) {
        await this.apply(identity, field, { command: 'fill', detail: { key: 'with', value: 'Test' }, source: 'ladder' });
        return;
      }
    }
  }

  /** Fields the app flags now. */
  async flagged(): Promise<number> {
    const current = await this.read();
    return current ? current.look.fields.filter((field) => field.invalid).length : 0;
  }

  /**
   * Gives every flagged field its next value from the ladder. When the app showed an error
   * message but flagged no field (`unmarked`), the text boxes this filler gave a value of its
   * own (built in, by kind, or from the ladder) go down the ladder instead. False when nothing
   * could change.
   */
  async retry(unmarked = false): Promise<boolean> {
    const current = await this.read();
    if (!current) return false;
    let changed = false;
    // A field is changed once per retry; the ones further down may move when one above changes.
    const all = current.look.fields.map((field, index) => ({ field, identity: current.ids[index] as string }));
    const flagged = all.filter((entry) => entry.field.invalid);
    const guessing = flagged.length === 0 && unmarked;
    const suspects = guessing ? all.filter((entry) => entry.field.kind === 'textbox' && this.ownValue(entry.identity)) : flagged;
    for (const { identity } of suspects) {
      const now = await this.read();
      if (!now) return changed;
      const index = now.ids.indexOf(identity);
      const field = now.look.fields[index];
      if (!field || (!guessing && !field.invalid) || this.fixed.has(identity) || !field.enabled) continue;
      const tried = this.records.get(identity)?.tried ?? [];
      let candidates: Choice[];
      if (field.kind === 'select' || field.kind === 'radio' || field.kind === 'autocomplete') {
        const count = this.lists.get(identity);
        candidates = optionLadder(count?.total ?? field.options, tried, count?.disabled ?? []).map((option) => ({ command: 'select', detail: { key: 'option', value: option }, source: 'ladder' }));
      } else if (field.kind === 'date') {
        candidates = DATE_LADDER.filter((date) => !tried.includes(date)).map((date) => ({ command: 'pick date', detail: { key: 'date', value: date }, source: 'ladder' }));
      } else if (field.kind === 'checkbox' || field.kind === 'switch') {
        candidates = tried.length < 2 ? [{ command: field.filled ? 'uncheck' : 'check', detail: null, source: 'ladder' }] : [];
      } else if (field.kind === 'upload' || field.kind === 'otp') {
        candidates = [];
      } else {
        candidates = ladderFor(field, tried).map((value) => ({ command: 'fill', detail: { key: 'with', value }, source: 'ladder' }));
      }
      // A value the step cannot take (an option that cannot be picked) gives way to the next one.
      for (const next of candidates.slice(0, 3)) {
        if (await this.apply(identity, field, next)) {
          changed = true;
          break;
        }
      }
    }
    return changed;
  }

  /** True when the field's value came from this filler alone: built in, by kind, or the ladder. */
  private ownValue(identity: string): boolean {
    const source = this.records.get(identity)?.source;
    return source === 'built in' || source === 'kind' || source === 'ladder';
  }

  /** The values tried for each field, for the stuck queue. */
  fields(): FieldRecord[] {
    return Array.from(this.records.values());
  }

  /**
   * The steps a journey replays: each field's last step, where it was done, for the fields the
   * form still shows. Probes and values the ladder replaced are left out.
   */
  steps(): WrittenStep[] {
    const present = new Set(this.look ? identities(this.look.fields) : []);
    const last = new Map<string, number>();
    this.done.forEach((entry, index) => last.set(entry.identity, index));
    return this.done.filter((entry, index) => last.get(entry.identity) === index && (present.has(entry.identity) || ownStep(entry.identity))).map((entry) => entry.step);
  }

  /** The decisions known for this form, old and new. */
  allDecisions(): ChoiceDecision[] {
    return [...this.decisions];
  }

  /** The identity a decision's field has in the form as last read, for naming a variant's field. */
  identityOf(decision: ChoiceDecision): { identity: string; field: FormField } | null {
    if (!this.look) return null;
    const ids = identities(this.look.fields);
    const index = this.look.fields.findIndex((field) => plain(field.description.label) === plain(decision.label) && field.kind === decision.kind);
    return index >= 0 ? { identity: ids[index] as string, field: this.look.fields[index] as FormField } : null;
  }
}
