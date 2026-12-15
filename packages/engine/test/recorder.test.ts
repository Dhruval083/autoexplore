import { describe, expect, it } from 'vitest';
import { Values } from '../src/core/config/values.js';
import type { ScreenFacts } from '../src/core/inpage/types.js';
import { parseTarget, type Segment } from '../src/core/selectors/grammar.js';
import { inspectJourney } from '../src/core/yaml/lint.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';
import type { WrittenStep } from '../src/core/yaml/write.js';
import type { SeenElement } from '../src/recorder/events.js';
import { tagsFromName, titleFromName } from '../src/recorder/save.js';
import { relativeDate, StepBuilder, type StepBuilderOptions } from '../src/recorder/steps.js';

function segments(raw: string): Segment[] {
  const parsed = parseTarget(raw);
  if (!parsed.ok) throw new Error(`${raw}: ${parsed.message}`);
  return parsed.target.segments;
}

let nextId = 1;
function element(label: string, targets: string[], more: Partial<Pick<SeenElement, 'text' | 'secret' | 'kind'>> & { textTarget?: string } = {}): SeenElement {
  nextId += 1;
  return {
    id: `e${nextId}`,
    kind: more.kind ?? 'button',
    label,
    targets: targets.map(segments),
    text: more.textTarget ? segments(more.textTarget) : null,
    secret: more.secret ?? false,
  };
}

const HOME: ScreenFacts = { path: '/accountsDashboard', dialog: false, title: 'Accounts' };
const FORM: ScreenFacts = { path: '/payNow', dialog: false, title: 'Transfer via PayNow' };
const OTP: ScreenFacts = { path: '/payNow', dialog: true, title: 'Verify yourself' };

function builder(more: Partial<StepBuilderOptions> = {}): StepBuilder {
  return new StepBuilder({
    kind: 'journey',
    writeFallbacks: 'when weak',
    secretNameFor: (text) => (text === 'Demo@1234' ? 'login.password' : text === 'demo.user' ? 'login.username' : undefined),
    today: () => new Date(2026, 11, 30, 15, 0),
    ...more,
  });
}

/** The steps as short lines, to compare at a glance. */
function lines(steps: WrittenStep[]): string[] {
  return steps.map((step) => {
    const parts = [step.name === '' ? step.command : `${step.command}: ${step.name}`];
    if (step.targets.length > 0) parts.push(`@ ${step.targets.join(' | ')}`);
    for (const [key, value] of Object.entries(step.details)) parts.push(`${key}=${value}`);
    return parts.join(' ');
  });
}

describe('dates in a recording', () => {
  const today = new Date(2026, 11, 30, 23, 30);
  const at = (year: number, month: number, day: number): number => new Date(year, month - 1, day).getTime();

  it('writes days from today on relative to today', () => {
    expect(relativeDate(at(2026, 12, 30), today)).toBe('today');
    expect(relativeDate(at(2026, 12, 31), today)).toBe('tomorrow');
    expect(relativeDate(at(2027, 1, 1), today)).toBe('in 2 days');
    expect(relativeDate(at(2027, 1, 29), today)).toBe('in 30 days');
  });

  it('writes a day in the past as the day itself', () => {
    expect(relativeDate(at(2026, 12, 29), today)).toBe('2026-12-29');
    expect(relativeDate(at(2026, 1, 5), today)).toBe('2026-01-05');
  });
});

describe('the name and tags of a recording', () => {
  it('makes a title from the file name', () => {
    expect(titleFromName('pay-and-transfer/paynow/mobile-happy')).toBe('Mobile happy');
    expect(titleFromName('common/login')).toBe('Login');
    expect(titleFromName('go_home')).toBe('Go home');
  });

  it('takes the folders as tags and tells negative from positive by the name', () => {
    expect(tagsFromName('pay-and-transfer/paynow/mobile-happy')).toEqual(['pay-and-transfer', 'paynow', 'positive']);
    expect(tagsFromName('services/change-password/neg-confirm-mismatch')).toEqual(['services', 'change-password', 'negative']);
    expect(tagsFromName('paynow/amount-too-high-neg')).toEqual(['paynow', 'negative']);
    expect(tagsFromName('negotiate')).toEqual(['positive']);
  });
});

describe('the name of a secret that was typed', () => {
  const values = new Values({ login: { username: 'demo.user', password: 'Demo@1234' }, pins: { short: '12' } }, { otp: '123456' }, {});

  it('finds the secret whose value is exactly the text', () => {
    expect(values.secretNameFor('Demo@1234')).toBe('login.password');
    expect(values.secretNameFor('demo.user')).toBe('login.username');
  });

  it('answers nothing for a part of a secret, a setting, or a very short text', () => {
    expect(values.secretNameFor('Demo@123')).toBeUndefined();
    expect(values.secretNameFor('123456')).toBeUndefined();
    expect(values.secretNameFor('12')).toBeUndefined();
    expect(values.secretNameFor('')).toBeUndefined();
  });
});

describe('turning what a person did into steps', () => {
  it('names each new screen and takes a snapshot of it', () => {
    const steps = builder();
    steps.push({ type: 'screen', screen: HOME });
    steps.push({ type: 'click', screen: HOME, element: element('PayNow', ['main > card[1]', 'card[1]'], { textTarget: 'text=PayNow' }) });
    steps.push({ type: 'screen', screen: FORM });
    steps.push({ type: 'click', screen: FORM, element: element('Next', ['testid=paynow-next']) });
    expect(lines(steps.finish(OTP))).toEqual([
      'on screen: Accounts route=/accountsDashboard',
      'snapshot',
      'click: PayNow @ main > card[1] | text=PayNow',
      'on screen: Transfer via PayNow route=/payNow',
      'snapshot',
      'click: Next @ testid=paynow-next',
      'on screen: Verify yourself @ dialog',
      'snapshot',
    ]);
  });

  it('takes the heading a page shows late as the name of its screen, until something is done there', () => {
    const steps = builder();
    steps.push({ type: 'screen', screen: { path: '/servicesHome', dialog: false, title: 'Accounts' } });
    steps.push({ type: 'screen', screen: { path: '/servicesHome', dialog: false, title: 'Services' } });
    steps.push({ type: 'click', screen: { path: '/servicesHome', dialog: false, title: 'Services' }, element: element('Upload', ['testid=upload']) });
    steps.push({ type: 'screen', screen: { path: '/servicesHome', dialog: false, title: 'Something else' } });
    expect(lines(steps.finish())).toEqual(['on screen: Services route=/servicesHome', 'snapshot', 'click: Upload @ testid=upload', 'snapshot']);
  });

  it('gives a screen its fixed name, whatever heading the page shows and whenever it shows it', () => {
    const greeting = (title: string): ScreenFacts => ({ path: '/accountsDashboard', dialog: false, title });
    const popup: ScreenFacts = { path: '/accountsDashboard', dialog: true, title: 'Session ending' };
    const fixed = (screen: ScreenFacts): string | undefined => (!screen.dialog && screen.path === '/accountsDashboard' ? 'Home' : undefined);

    const journey = builder({ screenName: fixed });
    journey.push({ type: 'screen', screen: greeting('') });
    journey.push({ type: 'screen', screen: greeting('Good evening, Alex Tan') });
    journey.push({ type: 'click', screen: greeting('Good evening, Alex Tan'), element: element('PayNow', ['testid=card-paynow']) });
    journey.push({ type: 'click', screen: FORM, element: element('Stay', ['testid=stay']) });
    journey.push({ type: 'click', screen: popup, element: element('Stay', ['testid=stay']) });
    expect(lines(journey.finish()).filter((line) => line.startsWith('on screen'))).toEqual([
      'on screen: Home route=/accountsDashboard',
      'on screen: Transfer via PayNow route=/payNow',
      'on screen: Session ending @ dialog',
    ]);

    const flow = builder({ kind: 'flow', screenName: fixed });
    flow.startOn(FORM);
    flow.push({ type: 'click', screen: FORM, element: element('Accounts', ['testid=nav-accounts']) });
    expect(lines(flow.finish(greeting('Good morning, Alex Tan')))).toEqual(['click: Accounts @ testid=nav-accounts', 'on screen: Home route=/accountsDashboard']);
  });

  it('does not count a trailing slash or a new title as a new screen', () => {
    const steps = builder();
    steps.push({ type: 'screen', screen: { path: '/auth/', dialog: false, title: 'Log in' } });
    steps.push({ type: 'click', screen: { path: '/auth', dialog: false, title: 'Log in' }, element: element('Chinese', ['testid=lang-zh']) });
    steps.push({ type: 'click', screen: { path: '/auth', dialog: false, title: 'A title in Chinese' }, element: element('English', ['testid=lang-en']) });
    expect(lines(steps.finish())).toEqual(['on screen: Log in route=/auth/', 'snapshot', 'click: Chinese @ testid=lang-zh', 'click: English @ testid=lang-en', 'snapshot']);
  });

  it('writes one fill for a field, however many keys were pressed', () => {
    const steps = builder();
    const amount = element('Amount (SGD)', ['testid=amount'], { kind: 'textbox' });
    steps.startOn(FORM);
    for (const value of ['2', '25', '25.', '25.0', '25.00']) steps.push({ type: 'typed', screen: FORM, element: amount, value });
    steps.push({ type: 'click', screen: FORM, element: element('Next', ['testid=next']) });
    expect(lines(steps.finish())).toEqual(['fill: Amount (SGD) @ testid=amount with=25.00', 'click: Next @ testid=next', 'snapshot']);
  });

  it('writes a second fill when the person comes back to a field', () => {
    const steps = builder();
    const amount = element('Amount', ['testid=amount'], { kind: 'textbox' });
    const note = element('Note', ['name=note'], { kind: 'textbox' });
    steps.startOn(FORM);
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '40000' });
    steps.push({ type: 'typed', screen: FORM, element: note, value: 'Rent' });
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '60000' });
    expect(lines(steps.finish())).toEqual(['fill: Amount @ testid=amount with=40000', 'fill: Note @ name=note with=Rent', 'fill: Amount @ testid=amount with=60000', 'snapshot']);
  });

  it('writes "clear" for a field that was emptied', () => {
    const steps = builder();
    const amount = element('Amount', ['testid=amount'], { kind: 'textbox' });
    steps.startOn(FORM);
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '5' });
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '' });
    expect(lines(steps.finish())).toEqual(['clear: Amount @ testid=amount', 'snapshot']);
  });

  it('writes the name of a secret in place of what was typed', () => {
    const steps = builder({ kind: 'flow' });
    steps.push({ type: 'screen', screen: { path: '/auth/', dialog: false, title: 'Log in' } });
    const user = element('Username', ['form > textbox[1]'], { kind: 'textbox' });
    const password = element('Password', ['type=password', 'form > password[1]'], { kind: 'password', secret: true });
    for (const value of ['d', 'demo', 'demo.user']) steps.push({ type: 'typed', screen: { path: '/auth/', dialog: false, title: 'Log in' }, element: user, value });
    for (const value of ['D', 'Demo@', 'Demo@1234']) steps.push({ type: 'typed', screen: { path: '/auth/', dialog: false, title: 'Log in' }, element: password, value });
    steps.push({ type: 'click', screen: { path: '/auth/', dialog: false, title: 'Log in' }, element: element('Log in', ['id=loginButton']) });
    expect(lines(steps.finish(HOME))).toEqual([
      'on screen: Log in route=/auth/',
      'fill: Username @ form > textbox[1] with=${login.username}',
      'fill: Password @ type=password | form > password[1] with=${login.password}',
      'click: Log in @ id=loginButton',
      'on screen: Accounts route=/accountsDashboard',
    ]);
    // The first letters of the password were in the field for a moment. They are no secret to add.
    expect(steps.missingSecrets).toEqual([]);
  });

  it('never writes a password it does not know, and gives the same password the same name', () => {
    const steps = builder();
    steps.startOn(FORM);
    const current = element('Current password', ['testid=password-current'], { kind: 'password', secret: true });
    const fresh = element('New password', ['name=newPassword'], { kind: 'password', secret: true });
    const again = element('Confirm new password', ['form > password[3]'], { kind: 'password', secret: true });
    steps.push({ type: 'typed', screen: FORM, element: current, value: 'Demo@1234' });
    steps.push({ type: 'typed', screen: FORM, element: fresh, value: 'Fresh#2026' });
    steps.push({ type: 'typed', screen: FORM, element: again, value: 'Fresh#2026' });
    const written = lines(steps.finish());
    expect(written).toEqual([
      'fill: Current password @ testid=password-current with=${login.password}',
      'fill: New password @ name=newPassword with=${recorded.new-password}',
      'fill: Confirm new password @ form > password[3] with=${recorded.new-password}',
      'snapshot',
    ]);
    expect(steps.missingSecrets).toEqual([{ name: 'recorded.new-password', field: 'New password' }]);
    expect(written.join('\n')).not.toContain('Fresh#2026');
    expect(written.join('\n')).not.toContain('Demo@1234');
  });

  it('gives two different unknown passwords two names, even in fields of the same name', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'typed', screen: FORM, element: element('PIN', ['form > password[1]'], { kind: 'password', secret: true }), value: '1111' });
    steps.push({ type: 'typed', screen: FORM, element: element('PIN', ['form > password[2]'], { kind: 'password', secret: true }), value: '2222' });
    steps.finish();
    expect(steps.missingSecrets.map((missing) => missing.name)).toEqual(['recorded.pin', 'recorded.pin-2']);
  });

  it('names the unknown password of the login flow login.password', () => {
    const steps = builder({ kind: 'flow', secretNameFor: () => undefined, unknownPasswordName: () => 'login.password' });
    steps.startOn(FORM);
    steps.push({ type: 'typed', screen: FORM, element: element('Password', ['type=password'], { kind: 'password', secret: true }), value: 'Secret#1' });
    expect(lines(steps.finish())[0]).toBe('fill: Password @ type=password with=${login.password}');
    expect(steps.missingSecrets).toEqual([{ name: 'login.password', field: 'Password' }]);
  });

  it('writes dropdowns, radio groups, checkboxes and keys as their own commands', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'chosen', screen: FORM, element: element('From', ['testid=from'], { kind: 'select' }), option: 'value=acc-1' });
    steps.push({ type: 'chosen', screen: FORM, element: element('Send alerts by', ['main > radio[1]'], { kind: 'radio' }), option: '2' });
    steps.push({ type: 'checked', screen: FORM, element: element('I accept', ['testid=terms'], { kind: 'checkbox' }), on: true });
    steps.push({ type: 'checked', screen: FORM, element: element('Remember me', ['name=remember'], { kind: 'checkbox' }), on: false });
    steps.push({ type: 'key', screen: FORM, key: 'Enter', element: element('Amount', ['name=amount'], { kind: 'textbox' }) });
    steps.push({ type: 'key', screen: OTP, key: 'Escape', element: null });
    expect(lines(steps.finish(FORM))).toEqual([
      'select: From @ testid=from option=value=acc-1',
      'select: Send alerts by @ main > radio[1] option=2',
      'check: I accept @ testid=terms',
      'uncheck: Remember me @ name=remember',
      'press: Enter @ name=amount',
      'on screen: Verify yourself @ dialog',
      'snapshot',
      'press: Escape',
      'on screen: Transfer via PayNow route=/payNow',
      'snapshot',
    ]);
  });

  it('B-56: a chosen event with search writes a select with a search line', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'chosen', screen: FORM, element: element('To', ['testid=to'], { kind: 'select' }), search: 'Big TV Prepaid' });
    expect(lines(steps.finish(FORM))).toEqual(['select: To @ testid=to search=Big TV Prepaid', 'snapshot']);
  });

  it('B-56: with both search and option, search comes before option', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'chosen', screen: FORM, element: element('To', ['testid=to'], { kind: 'select' }), option: '2', search: 'Big' });
    const written = steps.finish(FORM);
    expect(Object.keys(written[0]?.details ?? {})).toEqual(['search', 'option']);
    expect(lines(written)[0]).toBe('select: To @ testid=to search=Big option=2');
  });

  it('B-56: a chosen event with only an option is written as before', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'chosen', screen: FORM, element: element('To', ['testid=to'], { kind: 'select' }), option: 'value=BTV' });
    const written = steps.finish(FORM);
    expect(lines(written)[0]).toBe('select: To @ testid=to option=value=BTV');
    expect(written[0]?.details).toEqual({ option: 'value=BTV' });
  });

  it('keeps only the last day picked in a calendar', () => {
    const steps = builder();
    const when = element('When', ['form > date[1]'], { kind: 'date' });
    steps.startOn(FORM);
    steps.push({ type: 'date', screen: FORM, element: when, time: new Date(2026, 11, 30).getTime() });
    steps.push({ type: 'date', screen: FORM, element: when, time: new Date(2026, 11, 31).getTime() });
    expect(lines(steps.finish())).toEqual(['pick date: When @ form > date[1] date=tomorrow', 'snapshot']);
  });

  it('leaves out the click that only opened the file window', () => {
    const changes: string[] = [];
    const steps = builder({ onStep: (change, step) => changes.push(`${change} ${step.command}`) });
    steps.startOn(FORM);
    steps.push({ type: 'click', screen: FORM, element: element('Choose file', ['form > button[1]'], { textTarget: 'text=Choose file' }) });
    steps.push({ type: 'chooser' });
    steps.push({ type: 'file', screen: FORM, element: element('Choose file', ['testid=upload-input'], { kind: 'upload' }) });
    expect(lines(steps.finish())).toEqual(['upload: Choose file @ testid=upload-input', 'snapshot']);
    expect(changes).toEqual(['added click', 'removed click', 'added upload', 'added snapshot']);
  });

  it('writes no step for a link that leaves the app, and says so (B-34)', () => {
    const told: string[] = [];
    const steps = builder({ onLeftOut: (why) => told.push(why) });
    steps.startOn(FORM);
    steps.push({ type: 'typed', screen: FORM, element: element('Amount', ['testid=amount'], { kind: 'textbox' }), value: '10' });
    steps.push({ type: 'left out', screen: FORM, why: 'a link to another site' });
    steps.push({ type: 'left out', screen: FORM, why: 'a link that opens a new tab' });
    steps.push({ type: 'click', screen: FORM, element: element('Next', ['testid=next']) });
    expect(lines(steps.finish())).toEqual(['fill: Amount @ testid=amount with=10', 'click: Next @ testid=next', 'snapshot']);
    expect(told).toEqual(['a link to another site', 'a link that opens a new tab']);
  });

  it('reaches a hidden file input with no test id through the button that opens it', () => {
    const steps = builder();
    steps.startOn(FORM);
    steps.push({ type: 'click', screen: FORM, element: element('Choose file', ['testid=choose-file']) });
    steps.push({ type: 'chooser' });
    steps.push({ type: 'file', screen: FORM, element: element('upload 1', ['form > upload[1]'], { kind: 'upload' }) });
    expect(lines(steps.finish())).toEqual(['upload: Choose file @ testid=choose-file', 'snapshot']);
  });

  it('ends a shared flow by checking where it has led, and takes no snapshots', () => {
    const steps = builder({ kind: 'flow' });
    steps.startOn(FORM);
    steps.push({ type: 'click', screen: FORM, element: element('Accounts', ['testid=nav-accounts']) });
    expect(lines(steps.finish(HOME))).toEqual(['click: Accounts @ testid=nav-accounts', 'on screen: Accounts route=/accountsDashboard']);
  });

  it('ends a shared flow with "on screen" even when it stayed on the screen it started on', () => {
    const steps = builder({ kind: 'flow' });
    steps.startOn(HOME);
    steps.push({ type: 'click', screen: HOME, element: element('Accounts', ['testid=nav-accounts']) });
    expect(lines(steps.finish(HOME))).toEqual(['click: Accounts @ testid=nav-accounts', 'on screen: Accounts route=/accountsDashboard']);
  });

  it('says that nothing was done when the person only looked', () => {
    const steps = builder();
    steps.push({ type: 'screen', screen: HOME });
    expect(steps.hasActions).toBe(false);
    expect(lines(steps.finish(HOME))).toEqual(['on screen: Accounts route=/accountsDashboard', 'snapshot']);
    steps.push({ type: 'click', screen: HOME, element: element('Pay', ['testid=nav-pay']) });
    expect(steps.hasActions).toBe(true);
  });

  it('tells about each step once, when it will not change any more', () => {
    const told: string[] = [];
    const steps = builder({ onStep: (change, step, number) => told.push(`${number} ${change} ${step.command}${step.details['with'] ? ` ${step.details['with']}` : ''}`) });
    steps.startOn(FORM);
    const amount = element('Amount', ['testid=amount'], { kind: 'textbox' });
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '1' });
    steps.push({ type: 'typed', screen: FORM, element: amount, value: '12' });
    expect(told).toEqual([]);
    steps.push({ type: 'click', screen: FORM, element: element('Next', ['testid=next']) });
    expect(told).toEqual(['1 added fill 12', '2 added click']);
  });
});

describe('"press" with and without a target', () => {
  const read = (text: string) => {
    const parsed = parseJourneyText(text, '/workspace/journeys/manual/sample.yaml');
    return { problems: parsed.problems.filter((problem) => problem.severity === 'error').map((problem) => problem.message), journey: parsed.journey };
  };

  it('is a valid step either way', () => {
    const { problems, journey } = read('flow: Keys\nsteps:\n  - press: Escape\n  - press: Enter\n    target: name=amount\n');
    expect(problems).toEqual([]);
    expect(journey?.steps.map((step) => step.targets.length)).toEqual([0, 1]);
    expect(journey ? inspectJourney(journey).filter((problem) => problem.severity === 'error') : ['not read']).toEqual([]);
  });
});

describe('a box scrolled to its end (B-55)', () => {
  const TERMS: ScreenFacts = { path: '/termsAndConditions', dialog: false, title: 'Terms and conditions' };

  it('B-55: writes "scroll to the bottom", named after the screen, with the box\'s own targets', () => {
    const steps = builder();
    steps.push({ type: 'screen', screen: TERMS });
    steps.push({ type: 'scrolled', screen: TERMS, element: element('Terms box', ['testid=terms-box']) });
    steps.push({ type: 'click', screen: TERMS, element: element('Accept', ['testid=terms-accept']) });
    expect(lines(steps.finish(HOME))).toEqual([
      'on screen: Terms and conditions route=/termsAndConditions',
      'snapshot',
      'scroll to the bottom: Terms and conditions @ testid=terms-box',
      'click: Accept @ testid=terms-accept',
      'on screen: Accounts route=/accountsDashboard',
      'snapshot',
    ]);
  });

  it('B-55: writes it with no target when the box has none', () => {
    const steps = builder();
    steps.startOn(TERMS);
    steps.push({ type: 'scrolled', screen: TERMS, element: null });
    steps.push({ type: 'click', screen: TERMS, element: element('Accept', ['testid=terms-accept']) });
    expect(lines(steps.finish())).toEqual(['scroll to the bottom: Terms and conditions', 'click: Accept @ testid=terms-accept', 'snapshot']);
  });

  it('B-55: writes one step for two scrolls of the same box in a row, two for different boxes', () => {
    const steps = builder();
    steps.startOn(TERMS);
    const box = element('Terms box', ['testid=terms-box']);
    steps.push({ type: 'scrolled', screen: TERMS, element: box });
    steps.push({ type: 'scrolled', screen: TERMS, element: element('Terms box', ['testid=terms-box']) });
    steps.push({ type: 'scrolled', screen: TERMS, element: null });
    steps.push({ type: 'scrolled', screen: TERMS, element: null });
    expect(lines(steps.finish())).toEqual(['scroll to the bottom: Terms and conditions @ testid=terms-box', 'scroll to the bottom: Terms and conditions', 'snapshot']);
  });

  it('B-55: closes a pending fill first, with its value', () => {
    const steps = builder();
    steps.startOn(FORM);
    const note = element('Note', ['name=note'], { kind: 'textbox' });
    steps.push({ type: 'typed', screen: FORM, element: note, value: 'Rent' });
    steps.push({ type: 'scrolled', screen: FORM, element: null });
    steps.push({ type: 'typed', screen: FORM, element: note, value: 'Rent paid' });
    expect(lines(steps.finish())).toEqual([
      'fill: Note @ name=note with=Rent',
      'scroll to the bottom: Transfer via PayNow',
      'fill: Note @ name=note with=Rent paid',
      'snapshot',
    ]);
  });

  it('B-55: adds no snapshot for it in a flow, and counts as an action', () => {
    const steps = builder({ kind: 'flow' });
    steps.startOn(TERMS);
    expect(steps.hasActions).toBe(false);
    steps.push({ type: 'scrolled', screen: TERMS, element: null });
    expect(steps.hasActions).toBe(true);
    steps.push({ type: 'click', screen: TERMS, element: element('Accept', ['testid=terms-accept']) });
    expect(lines(steps.finish(HOME))).toEqual(['scroll to the bottom: Terms and conditions', 'click: Accept @ testid=terms-accept', 'on screen: Accounts route=/accountsDashboard']);
  });
});
