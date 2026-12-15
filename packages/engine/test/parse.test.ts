import { describe, expect, it } from 'vitest';
import { formatProblem, type Problem } from '../src/core/problems.js';
import { inspectJourney } from '../src/core/yaml/lint.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';

const FILE = '/workspace/journeys/manual/sample.yaml';

function read(text: string) {
  return parseJourneyText(text, FILE);
}

function messages(problems: readonly Problem[]): string[] {
  return problems.map((problem) => formatProblem(problem, 'sample.yaml'));
}

const GOOD = `journey: PayNow to a mobile number
about: The shortest happy path.
tags: [paynow, positive]
use: common/login

steps:
  - on screen: Accounts
    route: /accounts
  - click: PayNow
    target:
      - testid=card-paynow
      - main > card[1]
  - fill: Amount (SGD)
    target: testid=amount-input
    with: "25.00"
  - select: Purpose
    target: name=purpose
    option: value=OTH
  - pick date: Transfer date
    target: form > date[1]
    date: tomorrow
  - snapshot: Review
    ignore:
      - testid=reference-number
  - click: Maybe a banner
    target: testid=banner-close
    optional: yes
    timeout: 2 seconds
    note: Shown only on the first visit.
  - wait: 1 second
  - go back
`;

describe('reading a journey file', () => {
  it('reads the header and every step with its line', () => {
    const { journey, problems } = read(GOOD);
    expect(messages(problems)).toEqual([]);
    expect(journey).toMatchObject({ kind: 'journey', title: 'PayNow to a mobile number', tags: ['paynow', 'positive'], use: ['common/login'] });
    const steps = journey?.steps ?? [];
    expect(steps.map((step) => step.command)).toEqual(['on screen', 'click', 'fill', 'select', 'pick date', 'snapshot', 'click', 'wait', 'go back']);
    expect(steps[0]).toMatchObject({ name: 'Accounts', line: 7, details: { route: '/accounts' } });
    expect(steps[1]?.targets.map((entry) => [entry.target.raw, entry.line])).toEqual([['testid=card-paynow', 11], ['main > card[1]', 12]]);
    expect(steps[2]).toMatchObject({ details: { with: '25.00' }, detailLines: { with: 15 } });
    expect(steps[5]?.ignore.map((entry) => entry.target.raw)).toEqual(['testid=reference-number']);
    expect(steps[6]).toMatchObject({ optional: true, timeoutMs: 2000, note: 'Shown only on the first visit.' });
    expect(steps[7]).toMatchObject({ command: 'wait', name: '1 second' });
    expect(steps[8]).toMatchObject({ command: 'go back', name: '', line: 31 });
  });

  it('keeps every value as text, so amounts and codes are typed as written', () => {
    const { journey } = read('journey: T\nuse: common/login\nsteps:\n  - fill: Code\n    target: name=code\n    with: 007\n  - fill: Amount\n    target: name=amount\n    with: 1e3\n');
    expect(journey?.steps.map((step) => step.details['with'])).toEqual(['007', '1e3']);
  });

  it('reads "use: []" as a journey that starts logged out', () => {
    const { journey, problems } = read('journey: Wrong password\nuse: []\nsteps:\n  - open: /auth/\n');
    expect(messages(problems)).toEqual([]);
    expect(journey?.use).toEqual([]);
  });

  it('reads a shared flow, which needs no "use:" line', () => {
    const { journey, problems } = read('flow: Log in\nsteps:\n  - open: /auth/\n  - click: Log in\n    target: id=loginButton\n');
    expect(messages(problems)).toEqual([]);
    expect(journey?.kind).toBe('flow');
  });
});

describe('mistakes in a journey file', () => {
  const journey = (steps: string): string => `journey: T\nuse: common/login\nsteps:\n${steps}`;

  it('names an unknown command and offers the closest one', () => {
    expect(messages(read(journey('  - clik: Next\n    target: testid=next\n')).problems)).toEqual(['sample.yaml, line 4: unknown command "clik". Did you mean "click"?']);
  });

  it('says how to fix a step with no target', () => {
    expect(messages(read(journey('  - fill: Amount (SGD)\n    with: "25.00"\n')).problems)).toEqual([
      'sample.yaml, line 4: step "fill: Amount (SGD)" has no target.\n  Add a "target:" line under it, or record the step with "autoexplore record".',
    ]);
  });

  it('points at the line of a target that cannot be read', () => {
    expect(messages(read(journey('  - click: Next\n    target:\n      - testid=next\n      - buton[1]\n')).problems)).toEqual([
      'sample.yaml, line 7: target "buton[1]": unknown word "buton". Did you mean "button"?.',
    ]);
  });

  it('checks detail lines against the command', () => {
    const found = messages(read(journey('  - fill: Amount\n    target: name=amount\n    wiht: "1"\n  - select: Purpose\n    target: name=purpose\n    option: Savings\n  - wait: a bit\n  - pick date: Day\n    target: form > date[1]\n')).problems);
    expect(found[0]).toBe('sample.yaml, line 6: "wiht:" is not a line that "fill" can have. Did you mean "with"?');
    expect(found.some((line) => line.startsWith('sample.yaml, line 4: step "fill: Amount" has no "with:" line.'))).toBe(true);
    expect(found.some((line) => line.startsWith('sample.yaml, line 9: "option: Savings"'))).toBe(true);
    expect(found.some((line) => line.startsWith('sample.yaml, line 10: "wait: a bit":'))).toBe(true);
    expect(found.some((line) => line.startsWith('sample.yaml, line 11: step "pick date: Day" has no "date:" line.'))).toBe(true);
  });

  it('B-56: select with only a search line parses clean', () => {
    const { journey: parsed, problems } = read(journey('  - select: To\n    target: testid=to\n    search: Big TV Prepaid\n'));
    expect(messages(problems)).toEqual([]);
    expect(parsed?.steps[0]?.details['search']).toBe('Big TV Prepaid');
  });

  it('B-56: select with both a search line and an option line parses clean', () => {
    expect(messages(read(journey('  - select: To\n    target: testid=to\n    search: Big\n    option: 2\n')).problems)).toEqual([]);
  });

  it('B-56: select with neither an option line nor a search line is an error', () => {
    const found = messages(read(journey('  - select: To\n    target: testid=to\n')).problems);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('sample.yaml, line 4: step "select: To" has neither an "option:" nor a "search:" line.');
  });

  it('B-56: a search line with an empty value is an error', () => {
    const found = messages(read(journey('  - select: To\n    target: testid=to\n    search: ""\n')).problems);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((line) => line.includes('search'))).toBe(true);
  });

  it('asks for "use:" in a journey and for a known first line', () => {
    expect(messages(read('journey: T\nsteps:\n  - go back\n').problems)).toEqual([
      'sample.yaml, line 1: the journey has no "use:" line.\n  Add "use: common/login". Write "use: []" only for a journey that must start logged out.',
    ]);
    expect(messages(read('title: T\nsteps: []\n').problems)[0]).toContain('must start with "journey:", "flow:" or "guide:"');
    expect(messages(read(journey('')).problems.slice(-1))[0]).toContain('"steps:"');
  });

  it('reports a file that is not valid YAML once, without follow-up noise', () => {
    const { journey: parsed, problems } = read('journey: Broken: title\nuse: common/login\nsteps:\n  - go back\n');
    expect(parsed).toBeUndefined();
    expect(problems).toHaveLength(1);
    expect(problems[0]?.severity).toBe('error');
    const tabbed = read('journey: T\nuse: common/login\nsteps:\n\t- go back\n');
    expect(tabbed.journey).toBeUndefined();
    expect(messages(tabbed.problems).join('\n')).toMatch(/tab/i);
  });

  it('refuses the same line twice in one step', () => {
    const { problems } = read(journey('  - fill: Amount\n    target: name=amount\n    with: "1"\n    with: "2"\n'));
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0]?.line).toBe(7);
  });
});

describe('lint checks that need no workspace', () => {
  const inspect = (steps: string, today = new Date(2026, 11, 6)): string[] => {
    const { journey } = read(`journey: T\nuse: common/login\nsteps:\n${steps}`);
    if (!journey) throw new Error('the sample must be readable');
    return messages(inspectJourney(journey, undefined, today));
  };

  it('warns about targets that depend on the language or on raw CSS', () => {
    expect(inspect('  - click: Next\n    target: text=Next\n  - click: Close\n    target: css=.close\n')).toEqual([
      'sample.yaml, line 5: warning: "text=Next" works only in the language it was recorded in.',
      'sample.yaml, line 7: warning: "css=.close" is a raw CSS selector. Prefer a test id, an id, a name or a position.',
    ]);
  });

  it('warns about an id the app makes up while drawing the page, such as React\'s (B-35)', () => {
    expect(inspect('  - fill: Pay (SGD)\n    target: id=«r1k»\n    with: "90.00"\n  - click: Next\n    target: id=loginButton\n')).toEqual([
      'sample.yaml, line 5: warning: "id=«r1k»" is an id the app makes up while the page is drawn, so it can change.\n  Record the step again, or ask for a test id: the recorder no longer writes such ids (B-35).',
    ]);
  });

  it('warns about a fixed date that has passed, and not about one still ahead', () => {
    expect(inspect('  - pick date: Day\n    target: form > date[1]\n    date: 2026-12-05\n')).toEqual([
      'sample.yaml, line 6: warning: the date 2026-12-05 has passed, so this step will fail.\n  Use "today", "tomorrow" or "in 7 days" to keep the journey working.',
    ]);
    expect(inspect('  - pick date: Day\n    target: form > date[1]\n    date: 2026-12-06\n')).toEqual([]);
    expect(inspect('  - pick date: Day\n    target: form > date[1]\n    date: tomorrow\n')).toEqual([]);
  });
});
