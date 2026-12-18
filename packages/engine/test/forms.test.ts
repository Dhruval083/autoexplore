// Form filling's plain logic (docs/ARCHITECTURE.md, 7.14): data rules, the values a field gets,
// the ladder, option shapes, and the filler itself on a form kept in memory. What needs a
// browser is proven by exit check Z.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDataRules, parseDataRules, saveScreenRules, type DataRule } from '../src/core/config/data-rules.js';
import { SetupError } from '../src/core/problems.js';
import type { Kind } from '../src/core/selectors/kinds.js';
import { readYaml } from '../src/core/yaml/read.js';
import type { WrittenStep } from '../src/core/yaml/write.js';
import { FormFiller, identities, usablePositions, type FillDeps, type FillSettings } from '../src/explorer/forms/fill.js';
import type { FormField, FormLook } from '../src/explorer/forms/inpage.js';
import { formShape, groupByShape, spreadPositions, variantsOf } from '../src/explorer/forms/shapes.js';
import { mergePersonSteps, rulesFromAnswer } from '../src/explorer/forms/stuck.js';
import { BUILT_IN_NEW_PASSWORD, examplesIn, firstChoice, ladderFor, lengthsIn, madeUpCardNumber, optionLadder, ruleFor, seededPosition, type ChoiceContext } from '../src/explorer/forms/values.js';

// ---------------------------------------------------------------- helpers

interface FieldOptions {
  testId?: string;
  filled?: boolean;
  invalid?: boolean;
  required?: boolean;
  hints?: string[];
  maxLength?: number;
  type?: string;
  inputMode?: string;
  options?: number;
}

function field(kind: Kind, label: string, more: FieldOptions = {}): FormField {
  return {
    kind,
    description: { kind, label, targets: [], text: null, secret: kind === 'password' },
    ids: { testId: more.testId ?? null, name: null, id: null },
    filled: more.filled ?? false,
    invalid: more.invalid ?? false,
    required: more.required ?? false,
    enabled: true,
    readOnly: false,
    limits: { type: more.type ?? null, inputMode: more.inputMode ?? null, maxLength: more.maxLength ?? null, minLength: null, pattern: null, min: null, max: null },
    hints: more.hints ?? [],
    options: more.options ?? null,
    chosen: null,
    shown: null,
  };
}

const rule = (line: number, looksLike: string[], use: string, more: Partial<DataRule> = {}): DataRule => ({ line, looksLike, use, invalid: [], ...more });

const CONTEXT: ChoiceContext = { screen: 'Transfer', rules: [], otp: '123456', uploadFile: 'fixtures/sample-upload.pdf' };

// ---------------------------------------------------------------- data rules

describe('the data rules file', () => {
  const read = (text: string) => parseDataRules(readYaml(text, 'data-rules.yaml'));
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  it('reads rules for words and for one field of one screen, keeping values as written', () => {
    const { rules, problems } = read(
      [
        'rules:',
        '  - field looks like: [Amount, amt]',
        '    use: 25.00',
        '    invalid: [0, -5, abc]',
        '  - field looks like: email',
        '    use: test.user@example.com',
        '  - on screen: Transfer to another bank',
        '    field: Purpose',
        '    use: "4"',
        '  - field looks like: [terms]',
        '    use: yes',
      ].join('\n'),
    );
    expect(problems).toEqual([]);
    expect(rules).toEqual([
      { line: 2, looksLike: ['amount', 'amt'], use: '25.00', invalid: ['0', '-5', 'abc'] },
      { line: 5, looksLike: ['email'], use: 'test.user@example.com', invalid: [] },
      { line: 7, screen: 'Transfer to another bank', field: 'Purpose', looksLike: [], use: '4', invalid: [] },
      { line: 10, looksLike: ['terms'], use: 'yes', invalid: [] },
    ]);
  });

  it('reports an unknown key, a rule without use, a screen without a field, and a rule that matches nothing', () => {
    expect(read('rules:\n  - field looks like: [amount]\n    value: 5\n    use: "1"').problems[0]?.message).toMatch(/unknown setting "value"/);
    expect(read('rules:\n  - field looks like: [amount]').problems[0]?.message).toMatch(/needs a "use:" line/);
    expect(read('rules:\n  - on screen: Transfer\n    use: "1"').problems[0]?.message).toMatch(/both "on screen:" and "field:"/);
    expect(read('rules:\n  - use: "1"').problems[0]?.message).toMatch(/field looks like/);
  });

  it('gives no rules for a missing file and stops on a file with mistakes', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-rules-'));
    expect(loadDataRules(path.join(folder, 'data-rules.yaml'))).toEqual([]);
    writeFileSync(path.join(folder, 'data-rules.yaml'), 'rules:\n  - use: "1"\n', 'utf8');
    expect(() => loadDataRules(path.join(folder, 'data-rules.yaml'))).toThrow(SetupError);
  });
});

// ---------------------------------------------------------------- values

describe('the value a field gets', () => {
  it('takes a rule for this field of this screen first, then the first rule whose words match', () => {
    const rules = [rule(1, ['amount'], '25.00'), rule(2, ['amt', 'transfer amount'], '30.00'), rule(3, [], '99.00', { screen: 'transfer', field: 'Amount (SGD)' })];
    const amount = field('textbox', 'Amount (SGD)', { testId: 'amount-input' });
    expect(ruleFor(amount, { screen: 'Transfer', rules })?.use).toBe('99.00');
    expect(ruleFor(amount, { screen: 'Pay a bill', rules })?.use).toBe('25.00');
    expect(ruleFor(field('textbox', 'Amt'), { screen: 'x', rules })?.use).toBe('30.00');
    // The end of an id (txnAmount) matches; a word buried inside another does not.
    expect(ruleFor(field('textbox', 'Pay', { testId: 'txnamount' }), { screen: 'x', rules })?.use).toBe('25.00');
    expect(ruleFor(field('textbox', 'Paramountcy'), { screen: 'x', rules })).toBeNull();
  });

  it('uses the built-in values: passwords from the login, a new password, email, amount, a number, text', () => {
    const value = (subject: FormField) => firstChoice(subject, CONTEXT)?.detail?.value;
    expect(value(field('password', 'Current password'))).toBe('${login.password}');
    expect(value(field('password', 'New password'))).toBe(BUILT_IN_NEW_PASSWORD);
    expect(value(field('password', 'Confirm new password'))).toBe(BUILT_IN_NEW_PASSWORD);
    expect(value(field('textbox', 'Email address'))).toBe('test.user@example.com');
    expect(value(field('textbox', 'Amount'))).toBe('25.00');
    expect(value(field('textbox', 'Yearly income', { inputMode: 'numeric' }))).toBe('100');
    expect(value(field('textbox', 'Please specify', { maxLength: 2 }))).toBe('Te');
    expect(value(field('otp', 'One-time password'))).toBe('123456');
    expect(firstChoice(field('date', 'Transfer date'), CONTEXT)).toEqual({ command: 'pick date', detail: { key: 'date', value: 'tomorrow' }, source: 'kind' });
  });

  it('knows an amount by its currency, its placeholder or its decimal keyboard, and a card number by its words', () => {
    const value = (subject: FormField) => firstChoice(subject, CONTEXT)?.detail?.value;
    expect(value(field('textbox', 'Pay', { hints: ['S$'] }))).toBe('25.00');
    expect(value(field('textbox', 'How much (SGD)'))).toBe('25.00');
    expect(value(field('textbox', 'How much', { hints: ['0.00'] }))).toBe('25.00');
    expect(value(field('textbox', 'How much', { inputMode: 'decimal' }))).toBe('25.00');
    // Words that name a count win over a currency: a yearly income is whole dollars.
    expect(value(field('textbox', 'Yearly income (SGD)', { inputMode: 'numeric' }))).toBe('100');
    expect(value(field('textbox', 'Reference', { inputMode: 'numeric' }))).toBe('100');
    expect(value(field('textbox', 'Card number'))).toBe('4000000000000002');
    expect(value(field('textbox', 'To', { testId: 'cardNo', maxLength: 15 }))).toHaveLength(15);
    expect(firstChoice(field('textbox', 'Card number'), CONTEXT)?.source).toBe('built in');
  });

  it('makes up card numbers that pass the Luhn check', () => {
    const luhn = (digits: string): boolean => {
      let sum = 0;
      for (let index = 0; index < digits.length; index += 1) {
        let digit = Number(digits[digits.length - 1 - index]);
        if (index % 2 === 1) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
        sum += digit;
      }
      return sum % 10 === 0;
    };
    for (const length of [12, 13, 15, 16]) {
      expect(madeUpCardNumber(length)).toHaveLength(length);
      expect(luhn(madeUpCardNumber(length))).toBe(true);
    }
  });

  it('leaves alone what is already right, and ticks only a required box', () => {
    expect(firstChoice(field('textbox', 'Name', { filled: true }), CONTEXT)).toBeNull();
    expect(firstChoice(field('select', 'From', { filled: true }), CONTEXT)).toBeNull();
    expect(firstChoice(field('checkbox', 'Send me news'), CONTEXT)).toBeNull();
    expect(firstChoice(field('checkbox', 'I agree to the terms', { required: true }), CONTEXT)?.command).toBe('check');
    const rules = [rule(1, ['news'], 'no')];
    expect(firstChoice(field('checkbox', 'Send me news', { filled: true }), { ...CONTEXT, rules })?.command).toBe('uncheck');
    expect(firstChoice(field('select', 'Purpose'), { ...CONTEXT, rules: [rule(1, ['purpose'], 'value=OTH')] })?.detail).toEqual({ key: 'option', value: 'value=OTH' });
  });
});

describe('the ladder of other values', () => {
  it('finds the examples and lengths the app gives', () => {
    expect(examplesIn(['Enter a valid NRIC/FIN, for example S1234567A.', 'e.g. name@bank', 'S1234567A'])).toEqual(['S1234567A', 'name@bank']);
    expect(examplesIn(['Whole dollars, without cents'])).toEqual([]);
    expect(lengthsIn(field('textbox', 'SWIFT', { hints: ['8 or 11 letters or digits'], maxLength: 11 }))).toEqual([8, 11]);
  });

  it('tries the app example first, then lengths, then magnitudes, at most 8, and never a value tried', () => {
    const reference = field('textbox', 'Bill reference', { hints: ['8 to 12 digits'] });
    expect(ladderFor(reference, ['Test']).slice(0, 3)).toEqual(['12345678', 'AB12CD34', 'Test1234']);
    const nric = field('textbox', 'NRIC/FIN', { hints: ['Enter a valid NRIC/FIN, for example S1234567A.'] });
    expect(ladderFor(nric, ['Test'])[0]).toBe('S1234567A');
    const income = field('textbox', 'Yearly income', { inputMode: 'numeric', maxLength: 9 });
    const values = ladderFor(income, ['100']);
    expect(values).toContain('100000');
    expect(values).not.toContain('100');
    expect(values.length).toBeLessThanOrEqual(8);
    expect(values.every((value) => value.length <= 9)).toBe(true);
    expect(optionLadder(4, ['1'])).toEqual(['2', '3', '4']);
    // Group headings are never tried.
    expect(optionLadder(6, ['2'], [1, 4])).toEqual(['3', '5', '6']);
  });

  it('picks the same seeded position on every crawl, within the list', () => {
    const first = seededPosition(20261206, 'page:/x|select|from', 7);
    expect(seededPosition(20261206, 'page:/x|select|from', 7)).toBe(first);
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(7);
    expect(seededPosition(1, 'k', 1)).toBe(1);
  });
});

describe('option shapes', () => {
  it('spreads the options to try, groups them by the fields they show, and names the variants', () => {
    expect(spreadPositions(3, 10)).toEqual([1, 2, 3]);
    expect(spreadPositions(10, 4)).toEqual([1, 4, 7, 10]);
    expect(spreadPositions(0, 4)).toEqual([]);
    expect(formShape(['b', 'a', 'b'])).toBe('a\nb');
    const groups = groupByShape([
      { position: 1, shape: 'a' },
      { position: 2, shape: 'a' },
      { position: 3, shape: 'a\nb' },
    ]);
    expect(groups).toEqual([[1, 2], [3]]);
    expect(variantsOf('shapes', groups)).toEqual([1, 3]);
    expect(variantsOf('every option', groups)).toEqual([1, 2, 3]);
    expect(variantsOf('data list', groups)).toEqual([]);
  });
});

// ---------------------------------------------------------------- the filler

/**
 * A transfer form kept in memory: an amount, a purpose whose third option adds "Please
 * specify", a reference of 8 to 12 digits that is flagged once typed wrong, and a terms box.
 */
class FakeForm {
  values: Record<string, string> = { amount: '', purpose: '', specify: '', reference: '', terms: '' };
  touched = new Set<string>();
  steps: WrittenStep[] = [];
  /** Positions of the purpose list that cannot be picked, like group headings. */
  headings: number[] = [];
  /** How many purposes the list has, headings included. Position 3, or the last, adds "Please specify". */
  purposes = 3;

  private valid(id: string): boolean {
    const value = this.values[id] ?? '';
    if (id === 'amount') return /^\d+\.\d{2}$/.test(value);
    if (id === 'reference') return /^\d{8,12}$/.test(value);
    return value !== '';
  }

  private shows(id: string): boolean {
    return id !== 'specify' || this.values.purpose === String(this.purposes);
  }

  look(): FormLook {
    const make = (id: string, kind: Kind, label: string, more: FieldOptions = {}): FormField => ({
      ...field(kind, label, { testId: id, ...more }),
      filled: this.values[id] !== '',
      invalid: this.touched.has(id) && !this.valid(id),
      chosen: kind === 'select' && this.values[id] !== '' ? Number(this.values[id]) : null,
      shown: kind === 'select' && this.values[id] !== '' ? ['Gift', 'Family', 'Other'][Number(this.values[id]) - 1] ?? null : null,
    });
    const fields = [
      make('amount', 'textbox', 'Amount', { inputMode: 'decimal' }),
      make('purpose', 'select', 'Purpose'),
      make('specify', 'textbox', 'Please specify', { required: true }),
      make('reference', 'textbox', 'Reference', { hints: ['8 to 12 digits'] }),
      make('terms', 'checkbox', 'I agree to the terms', { required: true }),
    ].filter((one) => this.shows(one.ids.testId as string));
    const ready = fields.every((one) => this.valid(one.ids.testId as string));
    return { region: 'main', fields, main: { description: { kind: 'button', label: 'Next', targets: [], text: null, secret: false }, enabled: ready }, alerts: [], breadcrumb: 'Transfer' };
  }

  deps(): FillDeps {
    return {
      runStep: async (step) => {
        this.steps.push(step);
        const id = (step.targets[0] ?? '').replace('testid=', '');
        if (!(id in this.values) || !this.shows(id)) return { ok: false, message: 'not found' };
        if (step.command === 'select' && id === 'purpose' && this.headings.includes(Number(step.details.option))) return { ok: false, message: 'disabled' };
        if (step.command === 'fill') this.values[id] = step.details.with ?? '';
        if (step.command === 'select') this.values[id] = step.details.option ?? '';
        if (step.command === 'check') this.values[id] = 'yes';
        this.touched.add(id);
        return { ok: true };
      },
      readForm: async () => this.look(),
      countOptions: async (subject) => (subject.ids.testId === 'purpose' ? { total: this.purposes, disabled: this.headings } : null),
      targetsOf: (subject) => (subject.ids.testId ? [`testid=${subject.ids.testId}`] : []),
      mayClick: () => true,
    };
  }
}

const SETTINGS: FillSettings = {
  screen: 'Transfer',
  screenId: 'page:/transfer',
  rules: [rule(1, ['amount'], '25.00')],
  otp: '123456',
  uploadFile: 'fixtures/sample-upload.pdf',
  randomSeed: 20261206,
  optionsToTry: 10,
  pickOneAtRandom: [],
  tryEveryOption: [],
  decisions: [],
};

const line = (step: WrittenStep): string => `${step.command} ${step.targets[0]} ${Object.values(step.details).join(' ')}`.trim();

describe('filling a form', () => {
  it('fills in page order, probes the dropdown for variants, and fixes a flagged field from the ladder', async () => {
    const form = new FakeForm();
    const filler = new FormFiller(form.deps(), SETTINGS);
    expect(await filler.fill()).toBe(true);
    // The probe tried every purpose; the form shows the main one, so "Please specify" is gone.
    expect(form.steps.filter((step) => step.targets[0] === 'testid=purpose').map((step) => step.details.option)).toEqual(['1', '2', '3', '1']);
    const [decision] = filler.newDecisions;
    expect(decision).toMatchObject({ label: 'Purpose', options: 3, treatment: 'shapes', groups: [[1, 2], [3]], variants: [1, 3], names: { 1: 'Gift', 2: 'Family', 3: 'Other' } });

    expect(await filler.flagged()).toBe(1);
    expect(await filler.retry()).toBe(true);
    expect(await filler.flagged()).toBe(0);
    expect(filler.look?.main?.enabled).toBe(true);
    // Probes and the value the ladder replaced are not part of the journey.
    expect(filler.steps().map(line)).toEqual(['fill testid=amount 25.00', 'select testid=purpose 1', 'check testid=terms', 'fill testid=reference 12345678']);
    expect(filler.fields().find((record) => record.label === 'Reference')).toMatchObject({ tried: ['Test', '12345678'], source: 'ladder' });
  });

  it('fills a variant with the fields only that option shows, without probing again', async () => {
    const first = new FormFiller(new FakeForm().deps(), SETTINGS);
    await first.fill();
    const decision = first.newDecisions[0]!;
    const identity = first.identityOf(decision)!.identity;
    expect(identity).toBe('select|purpose|||purpose');

    const form = new FakeForm();
    const variant = new FormFiller(form.deps(), { ...SETTINGS, decisions: first.allDecisions(), variant: { field: identity, option: '3' } });
    await variant.fill();
    expect(variant.newDecisions).toEqual([]);
    expect(variant.steps().map(line)).toContain('fill testid=specify Test');
    expect(form.steps.filter((step) => step.targets[0] === 'testid=purpose')).toHaveLength(1);
  });

  it('tries every option when the seed says so, and picks a seeded position in a data list', async () => {
    const every = new FormFiller(new FakeForm().deps(), { ...SETTINGS, tryEveryOption: ['purpose'] });
    await every.fill();
    expect(every.newDecisions[0]).toMatchObject({ treatment: 'every option', variants: [1, 2, 3] });

    const form = new FakeForm();
    const random = new FormFiller(form.deps(), { ...SETTINGS, pickOneAtRandom: ['Purpose'] });
    await random.fill();
    const position = seededPosition(SETTINGS.randomSeed, 'page:/transfer|select|purpose|||purpose', 3);
    expect(random.newDecisions[0]).toMatchObject({ treatment: 'data list', groups: [[position]], variants: [] });
    expect(form.steps.filter((step) => step.targets[0] === 'testid=purpose').map((step) => step.details.option)).toEqual([String(position)]);
  });

  it('never picks a group heading: not at random, not when probing, not on the ladder', async () => {
    expect(usablePositions({ total: 6, disabled: [1, 4] })).toEqual([2, 3, 5, 6]);
    const random = new FakeForm();
    random.purposes = 6;
    random.headings = [1, 4];
    const filler = new FormFiller(random.deps(), { ...SETTINGS, pickOneAtRandom: ['Purpose'] });
    await filler.fill();
    const usable = [2, 3, 5, 6];
    const position = usable[seededPosition(SETTINGS.randomSeed, 'page:/transfer|select|purpose|||purpose', 4) - 1];
    expect(random.steps.filter((step) => step.targets[0] === 'testid=purpose').map((step) => step.details.option)).toEqual([String(position)]);
    expect(filler.newDecisions[0]).toMatchObject({ treatment: 'data list', options: 6, groups: [[position]] });

    const probed = new FakeForm();
    probed.purposes = 6;
    probed.headings = [1, 4];
    const prober = new FormFiller(probed.deps(), SETTINGS);
    await prober.fill();
    const tried = probed.steps.filter((step) => step.targets[0] === 'testid=purpose').map((step) => Number(step.details.option));
    expect(tried.some((option) => option === 1 || option === 4)).toBe(false);
    expect(prober.newDecisions[0]).toMatchObject({ treatment: 'shapes', options: 6, groups: [[2, 3, 5], [6]], variants: [2, 6] });
  });

  it('after an error message that flags no field, changes only the text boxes it filled by itself', async () => {
    const form = new FakeForm();
    const filler = new FormFiller(form.deps(), SETTINGS);
    await filler.fill();
    await filler.retry();
    expect(await filler.flagged()).toBe(0);
    expect(await filler.retry()).toBe(false);
    form.steps = [];
    expect(await filler.retry(true)).toBe(true);
    // The amount came from a rule and stays; the reference, from the ladder, moves on.
    expect(form.steps.map((step) => step.targets[0])).toEqual(['testid=reference']);
    expect(filler.fields().find((record) => record.label === 'Reference')?.tried).toHaveLength(3);
  });

  it('never changes a value a person gave, even when the app flags it', async () => {
    const form = new FakeForm();
    const given = new Map([['textbox|reference|||reference', { command: 'fill' as const, detail: { key: 'with' as const, value: 'abc' }, source: 'person' as const }]]);
    const filler = new FormFiller(form.deps(), { ...SETTINGS, given });
    await filler.fill();
    expect(await filler.flagged()).toBe(1);
    expect(await filler.retry()).toBe(false);
    expect(filler.steps().map(line)).toContain('fill testid=reference abc');
  });

  it('keeps the identity of fields that share a label apart', () => {
    expect(identities([field('textbox', 'Name'), field('textbox', 'Name'), field('select', 'Name')])).toEqual(['textbox||||name', 'textbox||||name#2', 'select||||name']);
  });
});

// ---------------------------------------------------------------- help from a person

describe('help from a person', () => {
  let folder = '';
  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  });

  const step = (command: string, name: string, target: string, details: Record<string, string> = {}): WrittenStep => ({ command, name, targets: [target], details });

  it('keeps the tool values for the fields the person left alone, then what the person did', () => {
    const tool = [step('fill', 'Amount', 'testid=amount', { with: '25.00' }), step('fill', 'Promo code', 'testid=promo-code', { with: 'Test' })];
    const person = [
      step('fill', 'Promo code', 'testid=promo-code', { with: 'DEMO-2026' }),
      step('click', 'Apply', 'testid=promo-apply'),
      { command: 'on screen', name: 'Redeem a promo code', targets: [], details: { route: '/promoRedeem' } },
    ];
    expect(mergePersonSteps(tool, person).map((one) => `${one.command} ${one.targets[0]} ${one.details['with'] ?? ''}`.trim())).toEqual([
      'fill testid=amount 25.00',
      'fill testid=promo-code DEMO-2026',
      'click testid=promo-apply',
    ]);
  });

  it('turns the values a person gave into rules, the last one winning, and never saves an unknown password', () => {
    const { rules, skipped } = rulesFromAnswer({
      steps: [
        step('fill', 'Promo code', 'testid=promo-code', { with: 'DEMO' }),
        step('fill', 'Promo code', 'testid=promo-code', { with: 'DEMO-2026' }),
        step('select', 'Purpose', 'testid=purpose', { option: '6' }),
        step('check', 'I agree', 'testid=terms'),
        step('fill', 'Current password', 'type=password', { with: '${recorded.current-password}' }),
        step('click', 'Apply', 'testid=promo-apply'),
      ],
      missingSecrets: [{ name: 'recorded.current-password', field: 'Current password' }],
    });
    expect(rules).toEqual([
      { field: 'Promo code', use: 'DEMO-2026' },
      { field: 'Purpose', use: '6' },
      { field: 'I agree', use: 'yes' },
    ]);
    expect(skipped).toEqual(['Current password']);
  });

  it('saves rules for one screen in data-rules.yaml, replacing the same field and keeping the rest of the file', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'autoexplore-rules-'));
    const file = path.join(folder, 'data-rules.yaml');
    writeFileSync(file, '# My rules\nrules:\n  - field looks like: [amount]\n    use: "25.00"\n', 'utf8');
    saveScreenRules(file, 'Redeem a promo code', [{ field: 'Promo code', use: 'DEMO' }]);
    saveScreenRules(file, 'Redeem a promo code', [{ field: 'Promo code', use: 'DEMO-2026' }, { field: 'Amount', use: '30.00' }]);
    const text = readFileSync(file, 'utf8');
    expect(text.startsWith('# My rules\n')).toBe(true);
    expect(loadDataRules(file).map((rule) => [rule.screen ?? '', rule.field ?? rule.looksLike.join(','), rule.use])).toEqual([
      ['', 'amount', '25.00'],
      ['Redeem a promo code', 'Promo code', 'DEMO-2026'],
      ['Redeem a promo code', 'Amount', '30.00'],
    ]);
    // A workspace with no rules file gets one.
    const fresh = path.join(folder, 'new-rules.yaml');
    saveScreenRules(fresh, 'Change password', [{ field: 'New password', use: 'Newpass2026' }]);
    expect(loadDataRules(fresh)).toMatchObject([{ screen: 'Change password', field: 'New password', use: 'Newpass2026' }]);
  });
});

// ---------------------------------------------------------------- a box that must be read first (B-55)

/**
 * A form kept in memory with a box of text above it. `turnsOn` says what the box turns on once
 * it is scrolled to its end: the main button, a checkbox, or nothing.
 */
class GateForm {
  steps: WrittenStep[] = [];
  scrolled = false;

  constructor(
    private readonly turnsOn: 'main' | 'checkbox' | 'nothing',
    private readonly unread: boolean | undefined,
  ) {}

  private checked = false;

  look(): FormLook {
    const open = this.scrolled || this.turnsOn === 'nothing';
    const boxes: FormField[] =
      this.turnsOn === 'checkbox' ? [{ ...field('checkbox', 'I have read the terms', { testId: 'read', filled: this.checked }), enabled: this.scrolled }] : [];
    const ready = this.turnsOn === 'checkbox' ? this.checked : open;
    return {
      region: 'main',
      fields: boxes,
      main: { description: { kind: 'button', label: 'Accept', targets: [], text: null, secret: false }, enabled: ready },
      alerts: [],
      breadcrumb: 'Terms',
      ...(this.unread === undefined ? {} : { unread: this.unread && !this.scrolled }),
    };
  }

  deps(): FillDeps {
    return {
      runStep: async (step) => {
        this.steps.push(step);
        if (step.command === 'scroll to the bottom') {
          this.scrolled = true;
          return { ok: true };
        }
        if (step.command === 'check' && this.scrolled) this.checked = true;
        return { ok: true };
      },
      readForm: async () => this.look(),
      countOptions: async () => null,
      targetsOf: (subject) => (subject.ids.testId ? [`testid=${subject.ids.testId}`] : []),
      mayClick: () => true,
    };
  }
}

describe('a form behind a box that must be scrolled to its end (B-55)', () => {
  const names = (steps: WrittenStep[]): string[] => steps.map((step) => step.command);

  it('B-55: scrolls first when the form looks unread, and keeps the step first when the main button turns on', async () => {
    const form = new GateForm('main', true);
    const filler = new FormFiller(form.deps(), SETTINGS);
    expect(await filler.fill()).toBe(true);
    expect(names(form.steps)[0]).toBe('scroll to the bottom');
    expect(form.steps[0]?.targets).toEqual([]);
    expect(filler.look?.main?.enabled).toBe(true);
    expect(names(filler.steps())).toEqual(['scroll to the bottom']);
  });

  it('B-55: keeps the step before the field steps when a checkbox turns on', async () => {
    const form = new GateForm('checkbox', true);
    const filler = new FormFiller(form.deps(), SETTINGS);
    expect(await filler.fill()).toBe(true);
    expect(names(filler.steps())).toEqual(['scroll to the bottom', 'check']);
    expect(filler.look?.main?.enabled).toBe(true);
  });

  it('B-55: drops the step when nothing turned on', async () => {
    const form = new GateForm('nothing', true);
    const filler = new FormFiller(form.deps(), SETTINGS);
    await filler.fill();
    expect(names(form.steps)).toContain('scroll to the bottom');
    expect(names(filler.steps())).not.toContain('scroll to the bottom');
  });

  it('B-55: runs no scroll when the form is not unread, or says nothing about it', async () => {
    for (const unread of [false, undefined]) {
      const form = new GateForm('checkbox', unread);
      const filler = new FormFiller(form.deps(), SETTINGS);
      await filler.fill();
      expect(names(form.steps)).not.toContain('scroll to the bottom');
      expect(names(filler.steps())).not.toContain('scroll to the bottom');
    }
  });
});

// ---------------------------------------------------------------- documents to open before Continue (B-61)

/** A form with no fields and links that lead nowhere; Continue turns on once all of them were clicked. */
class DocsForm {
  steps: WrittenStep[] = [];
  clicked = new Set<string>();
  region: 'main' | 'overlay' = 'main';

  constructor(
    private readonly titles: string[],
    private readonly opts: { turnsOn?: boolean; fields?: boolean; mainOn?: boolean; leaveAfter?: string } = {},
  ) {}

  look(): FormLook {
    const turnsOn = this.opts.turnsOn ?? true;
    const on = this.opts.mainOn === true || (turnsOn && this.titles.every((title) => this.clicked.has(title)));
    return {
      region: this.region,
      fields: this.opts.fields ? [field('textbox', 'Note', { testId: 'note', filled: true })] : [],
      documents: this.titles.map((title) => ({
        description: { kind: 'link', label: title, targets: [], text: null, secret: false },
        ids: { testId: null, name: null, id: null },
      })),
      main: { description: { kind: 'button', label: 'Continue', targets: [], text: null, secret: false }, enabled: on },
      alerts: [],
      breadcrumb: 'Documents',
    };
  }

  deps(mayClick: (label: string) => boolean = () => true): FillDeps {
    return {
      runStep: async (step) => {
        this.steps.push(step);
        const title = step.name;
        this.clicked.add(title);
        if (title === this.opts.leaveAfter) this.region = 'overlay';
        return { ok: true };
      },
      readForm: async () => this.look(),
      countOptions: async () => null,
      targetsOf: (subject) => (subject.ids.testId ? [`testid=${subject.ids.testId}`] : [`main > link[${this.titles.indexOf(subject.description.label) + 1}]`]),
      mayClick: (description) => mayClick(description.label),
    };
  }
}

describe('documents to open before Continue (B-61)', () => {
  const TITLES = ['General terms', 'Subscription terms', 'Product memo'];
  const labels = (steps: WrittenStep[]): string[] => steps.map((step) => step.name);

  it('B-61: clicks each document in order and keeps the steps when the main button turns on', async () => {
    const form = new DocsForm(TITLES);
    const filler = new FormFiller(form.deps(), SETTINGS);
    expect(await filler.fill()).toBe(true);
    expect(form.steps.map((step) => step.command)).toEqual(['click', 'click', 'click']);
    expect(labels(form.steps)).toEqual(TITLES);
    expect(filler.look?.main?.enabled).toBe(true);
    expect(labels(filler.steps())).toEqual(TITLES);
    expect(filler.steps().map((step) => step.targets[0])).toEqual(['main > link[1]', 'main > link[2]', 'main > link[3]']);
  });

  it('B-61: drops the clicks when nothing turned on', async () => {
    const form = new DocsForm(TITLES, { turnsOn: false });
    const filler = new FormFiller(form.deps(), SETTINGS);
    await filler.fill();
    expect(form.steps).toHaveLength(3);
    expect(filler.steps()).toEqual([]);
  });

  it('B-61: skips a document the do-not-click list names, and the form stays off', async () => {
    const form = new DocsForm(TITLES);
    const filler = new FormFiller(form.deps((label) => label !== 'Subscription terms'), SETTINGS);
    await filler.fill();
    expect(labels(form.steps)).toEqual(['General terms', 'Product memo']);
    expect(filler.look?.main?.enabled).toBe(false);
    expect(filler.steps()).toEqual([]);
  });

  it('B-61: clicks nothing when the form has fields, or the main button is already on', async () => {
    for (const opts of [{ fields: true }, { mainOn: true }]) {
      const form = new DocsForm(TITLES, opts);
      const filler = new FormFiller(form.deps(), SETTINGS);
      await filler.fill();
      expect(form.steps.filter((step) => step.command === 'click' && TITLES.includes(step.name))).toEqual([]);
    }
  });

  it('B-61: stops after a click when the region changes', async () => {
    const form = new DocsForm(TITLES, { leaveAfter: 'General terms' });
    const filler = new FormFiller(form.deps(), SETTINGS);
    await filler.fill();
    expect(labels(form.steps)).toEqual(['General terms']);
    expect(filler.steps()).toEqual([]);
  });
});
