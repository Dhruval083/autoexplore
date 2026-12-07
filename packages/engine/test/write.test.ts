import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';
import { workspacePaths } from '../src/core/config/workspace.js';
import { hasErrors } from '../src/core/problems.js';
import { findByName } from '../src/core/yaml/files.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';
import { formatJourney, toWrittenSteps, yamlText, type WrittenJourney } from '../src/core/yaml/write.js';

const FILE = '/workspace/journeys/manual/sample.yaml';

function readBack(text: string) {
  const parsed = parseJourneyText(text, FILE);
  expect(parsed.problems.filter((problem) => problem.severity === 'error')).toEqual([]);
  expect(parsed.journey).toBeDefined();
  return parsed.journey!;
}

describe('writing a value', () => {
  it('writes plain text plainly', () => {
    expect(yamlText('Amount (SGD)')).toBe('Amount (SGD)');
    expect(yamlText('testid=paynow-amount')).toBe('testid=paynow-amount');
    expect(yamlText('main > card[2]')).toBe('main > card[2]');
    expect(yamlText('${login.password}')).toBe('${login.password}');
    expect(yamlText('25.00')).toBe('25.00');
    expect(yamlText('/payNow')).toBe('/payNow');
  });

  it('puts quotes around text that YAML would read as something else', () => {
    for (const text of ['', ' leading space', 'trailing space ', 'ends with colon:', 'key: value', '# not a comment', 'a #comment', '- dash', '[list]', '{map}', '*star', '&and', '!bang', '"quoted"', "it's", '@handle', '`tick`', 'two\nlines', '%percent', '|pipe', '>fold', 'tab\there', 'null', 'true', '~', '0x1F', '1e3']) {
      const written = yamlText(text);
      const document = parseDocument(`with: ${written}\n`, { schema: 'failsafe' });
      expect(document.errors, `${JSON.stringify(text)} written as ${written}`).toEqual([]);
      expect(document.get('with'), `${JSON.stringify(text)} written as ${written}`).toBe(text);
    }
  });

  it('writes values a journey file reads back unchanged', () => {
    for (const text of ['Demo: the "long" way', '#12', '50%', 'a, b', "O'Neil", '+6581234567', '0012345678', 'yes', 'no']) {
      const document = parseJourneyText(`flow: T\nsteps:\n  - fill: Field\n    target: id=a\n    with: ${yamlText(text)}\n`, FILE);
      expect(hasErrors(document.problems), text).toBe(false);
      expect(document.journey?.steps[0]?.details['with'], text).toBe(text);
    }
  });

  it('keeps text of other languages as it is', () => {
    expect(yamlText('转账')).toBe('转账');
    expect(yamlText('text=付款与转账')).toBe('text=付款与转账');
  });
});

describe('writing a journey', () => {
  const journey: WrittenJourney = {
    kind: 'journey',
    title: 'PayNow to a mobile number',
    about: 'The shortest happy path.',
    tags: ['paynow', 'positive'],
    use: ['common/login'],
    steps: [
      { command: 'on screen', name: 'Accounts', targets: [], details: { route: '/accountsDashboard' } },
      { command: 'snapshot', name: '', targets: [], details: {} },
      { command: 'click', name: 'PayNow', targets: ['main > card[2]', 'text=PayNow'], details: {} },
      { command: 'on screen', name: 'Verify yourself', targets: ['dialog'], details: {} },
      { command: 'fill', name: 'Amount (SGD)', targets: ['testid=paynow-amount'], details: { with: '25.00' } },
      { command: 'select', name: 'From', targets: ['testid=from'], details: { option: 'value=acc-1' } },
      { command: 'pick date', name: 'When', targets: ['form > date[1]'], details: { date: 'tomorrow' } },
      { command: 'press', name: 'Enter', targets: ['name=amount'], details: {} },
      { command: 'press', name: 'Escape', targets: [], details: {} },
      { command: 'snapshot', name: '', targets: [], details: {}, ignore: ['testid=reference', 'testid=time'] },
      { command: 'click', name: 'Maybe', targets: ['id=maybe'], details: {}, optional: true, timeout: '30 seconds', note: 'Shown only sometimes.' },
    ],
  };

  it('lays the file out as the docs show it', () => {
    expect(formatJourney(journey)).toBe(`journey: PayNow to a mobile number
about: The shortest happy path.
tags: [paynow, positive]
use: common/login

steps:
  - on screen: Accounts
    route: /accountsDashboard
  - snapshot
  - click: PayNow
    target:
      - main > card[2]
      - text=PayNow
  - on screen: Verify yourself
    target: dialog
  - fill: Amount (SGD)
    target: testid=paynow-amount
    with: 25.00
  - select: From
    target: testid=from
    option: value=acc-1
  - pick date: When
    target: form > date[1]
    date: tomorrow
  - press: Enter
    target: name=amount
  - press: Escape
  - snapshot:
    ignore:
      - testid=reference
      - testid=time
  - click: Maybe
    target: id=maybe
    optional: yes
    timeout: 30 seconds
    note: Shown only sometimes.
`);
  });

  it('writes a file that reads back as the same steps', () => {
    const read = readBack(formatJourney(journey));
    expect(read.kind).toBe('journey');
    expect(read.title).toBe(journey.title);
    expect(read.tags).toEqual(journey.tags);
    expect(read.use).toEqual(journey.use);
    expect(toWrittenSteps(read)).toEqual(journey.steps);
  });

  it('writes a shared flow without tags, and without "use" when it needs none', () => {
    const text = formatJourney({ kind: 'flow', title: 'Log in', use: [], steps: [{ command: 'open', name: '/auth/', targets: [], details: {} }] });
    expect(text).toBe('flow: Log in\nsteps:\n  - open: /auth/\n');
    expect(readBack(text).kind).toBe('flow');
  });

  it('writes several shared flows as a list', () => {
    const text = formatJourney({ ...journey, use: ['common/login', 'common/go-home'] });
    expect(text).toContain('use: [common/login, common/go-home]');
    expect(readBack(text).use).toEqual(['common/login', 'common/go-home']);
  });

  it('keeps a title or a label that needs quotes', () => {
    const text = formatJourney({ ...journey, title: 'Pay: the "happy" path', steps: [{ command: 'click', name: 'Next: review #2', targets: ['id=next'], details: {} }] });
    const read = readBack(text);
    expect(read.title).toBe('Pay: the "happy" path');
    expect(read.steps[0]?.name).toBe('Next: review #2');
  });
});

describe('finding a journey or a flow by its name', () => {
  let root = '';
  const write = (relative: string): void => {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'flow: T\nsteps:\n  - open: /\n', 'utf8');
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'autoexplore-names-'));
    write('journeys/common/login.yaml');
    write('journeys/manual/pay/paynow.yaml');
    write('journeys/generated/pay/paynow.yaml');
    write('journeys/generated/pay/bills.yaml');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('finds shared flows, manual journeys before generated ones, and names with a folder in front', () => {
    const paths = workspacePaths(root);
    expect(findByName(paths, 'common/login')?.flowName).toBe('common/login');
    expect(findByName(paths, 'pay/paynow')?.flowName).toBe('manual/pay/paynow');
    expect(findByName(paths, 'pay/bills')?.flowName).toBe('generated/pay/bills');
    expect(findByName(paths, 'generated/pay/paynow.yaml')?.flowName).toBe('generated/pay/paynow');
    expect(findByName(paths, 'journeys/manual/pay/paynow.yaml')?.flowName).toBe('manual/pay/paynow');
    expect(findByName(paths, 'pay/nothing')).toBeUndefined();
    expect(findByName(paths, 'pay')).toBeUndefined();
  });
});
