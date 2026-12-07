import { describe, expect, it } from 'vitest';
import type { ProbeElement, ProbeFacts, ProbeNode } from '../src/core/inpage/types.js';
import { formatProbeReport, PROBE_LINE_WIDTH, probeFileName, probeSummary, safePath, wrapLine, type PopupFinding, type ProbeReportInput } from '../src/runner/probe-report.js';

function node(tag: string, more: Partial<ProbeNode> = {}): ProbeNode {
  return { tag, role: null, classes: [], hiddenClasses: 0, attributes: [], ...more };
}

function field(testIdLength: number | null, enabled = true): ProbeElement {
  const attributes: ProbeNode['attributes'] = [
    { name: 'aria-invalid', value: 'false' },
    { name: 'type', value: 'text' },
    { name: 'value', shape: 'empty' },
  ];
  if (testIdLength !== null) attributes.push({ name: 'data-testid', shape: `text(${testIdLength})` });
  return {
    kind: 'textbox',
    node: node('input', { classes: ['MuiInputBase-input', 'MuiOutlinedInput-input'], hiddenClasses: 1, attributes: attributes.sort((a, b) => a.name.localeCompare(b.name)) }),
    wrappers: [
      node('div', { classes: ['MuiInputBase-root', 'MuiOutlinedInput-root', 'MuiInputBase-colorPrimary', 'MuiInputBase-formControl', 'MuiInputBase-sizeSmall'] }),
      node('div', { classes: ['MuiFormControl-root'], attributes: [{ name: 'data-uds-component', shape: 'text(9)' }] }),
    ],
    target: testIdLength !== null ? 'test id' : 'position',
    enabled,
    checks: [],
    parts: [],
  };
}

const date: ProbeElement = {
  kind: 'date',
  node: node('input', { classes: ['MuiInputBase-input', 'Mui-readOnly'], attributes: [{ name: 'readonly', shape: 'empty' }, { name: 'type', value: 'text' }, { name: 'value', shape: 'text(23)' }] }),
  wrappers: [node('div', { classes: ['MuiInputBase-root'] })],
  target: 'position',
  enabled: true,
  checks: ['calendar button: found', 'typing allowed: no'],
  parts: [{ what: 'calendar button', node: node('button', { classes: ['MuiButtonBase-root', 'MuiIconButton-root'], hiddenClasses: 1, attributes: [{ name: 'tabindex', value: '0' }, { name: 'type', value: 'button' }] }) }],
};

const unknown: ProbeElement = {
  kind: null,
  node: node('div', { role: 'spinbutton', hiddenClasses: 2, attributes: [{ name: 'aria-valuenow', shape: 'digits(2)' }, { name: 'tabindex', value: '0' }] }),
  wrappers: [],
  target: 'none',
  enabled: true,
  checks: [],
  parts: [],
};

/** A list with no kind inside a dialog, like the date picker of the bank's Pay to cards page (B-34). */
const list: ProbeElement = {
  kind: null,
  node: node('div', { role: 'listbox', hiddenClasses: 1, attributes: [{ name: 'aria-label', shape: 'text(20)' }] }),
  wrappers: [node('div', { role: 'dialog', hiddenClasses: 1, attributes: [{ name: 'aria-label', shape: 'text(11)' }, { name: 'aria-modal', value: 'true' }] })],
  target: 'none',
  enabled: true,
  checks: [],
  parts: [],
  holds: [{ count: 31, reacting: 31, node: node('div', { role: 'option', hiddenClasses: 1, attributes: [{ name: 'aria-selected', value: 'false' }, { name: 'data-value', shape: 'text(10)' }] }) }],
};

function facts(more: Partial<ProbeFacts> = {}): ProbeFacts {
  return {
    path: '/transferToOwnAccount',
    page: {
      react: true,
      materialUi: true,
      kinds: { link: 9, button: 3, select: 2, date: 1, 'icon button': 1, textbox: 3 },
      unclassified: 2,
      interactive: 19,
      withTestId: 4,
      emptyTestIds: 0,
      duplicateTestIds: [],
      scripts: [],
    },
    handlersReadable: true,
    dialogs: 0,
    forms: 1,
    busy: false,
    blank: false,
    elements: [field(10), field(14), field(null, false), date],
    unknown: [unknown, list],
    ...more,
  };
}

const popup: PopupFinding = {
  kind: 'date',
  position: 1,
  total: 1,
  outcome: 'opened',
  found: 'tool found 31 days, 26 can be picked, next month button: yes, previous: yes',
  popup: {
    roots: [
      {
        chain: [node('div', { role: 'presentation', classes: ['MuiPopover-root', 'MuiModal-root'] }), node('div', { role: 'dialog', classes: ['MuiBox-root'], hiddenClasses: 1 })],
        repeated: { count: 26, reacting: 26, node: node('button', { role: 'gridcell', classes: ['MuiButtonBase-root'], attributes: [{ name: 'data-timestamp', shape: 'digits(13)' }, { name: 'type', value: 'button' }] }) },
      },
    ],
  },
  closed: true,
};

function input(more: Partial<ProbeReportInput> = {}): ProbeReportInput {
  return { facts: facts(), popups: null, reached: 'after the journey manual/pay/own-form', when: new Date(2026, 11, 6, 9, 5), browser: 'chrome 158.0', only: null, ownClasses: false, ...more };
}

describe('cutting a line to the width of the report', () => {
  it('cuts at spaces and sets the rest in', () => {
    expect(wrapLine('one two three four', 9)).toEqual(['one two', '  three', '  four']);
    expect(wrapLine('short', 9)).toEqual(['short']);
    expect(wrapLine('', 9)).toEqual(['']);
  });

  it('cuts a word that is longer than a line', () => {
    expect(wrapLine('abcdefghijklmnop', 6)).toEqual(['abcdef', '  ghij', '  klmn', '  op']);
    for (const line of wrapLine(`start ${'x'.repeat(200)} end`, 20)) expect(line.length).toBeLessThanOrEqual(20);
  });
});

describe('the address in a probe report', () => {
  it('takes out parts that look like a record number', () => {
    expect(safePath('/payNow')).toBe('/payNow');
    expect(safePath('/accounts/0012345678/details')).toBe('/accounts/{digits(10)}/details');
    expect(safePath('/orders/3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b')).toBe('/orders/{generated}');
    expect(safePath('/t/a8Xk29LmQ0pZ71bC')).toBe('/t/{generated}');
    expect(safePath('/reviewAndConfirm/paynow')).toBe('/reviewAndConfirm/paynow');
    expect(safePath('/')).toBe('/');
  });

  it('names the file after the page', () => {
    expect(probeFileName('/payNow', false, null)).toBe('payNow.txt');
    expect(probeFileName('/reviewAndConfirm/paynow', true, null)).toBe('reviewAndConfirm-paynow-dialog.txt');
    expect(probeFileName('/', false, 'icon button')).toBe('home-icon-button.txt');
    expect(probeFileName('/accounts/0012345678', false, 'date')).toBe('accounts-digits10-date.txt');
  });
});

describe('the probe report', () => {
  const text = formatProbeReport(input({ popups: [popup] }));
  const lines = text.split('\n');

  it('keeps every line within 72 characters', () => {
    expect(PROBE_LINE_WIDTH).toBe(72);
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(72);
  });

  it('gives every numbered line a tag of its own', () => {
    const tags = lines.map((line) => /^([SEUP]\d+[a-z]*) /.exec(line)?.[1]).filter((tag): tag is string => tag !== undefined);
    expect(tags.length).toBeGreaterThan(20);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags).toContain('S1');
    expect(tags).toContain('E1a');
    expect(tags).toContain('U1');
    expect(tags).toContain('P1a');
  });

  it('puts elements built the same way into one entry and merges what differs', () => {
    // The two fields with a test id are one entry; the one without is built differently.
    expect(text).toContain('E1     textbox x2 | target: test id (2) | enabled: 2 of 2');
    expect(text).toContain('data-testid:text(10-14)');
    expect(text).toContain('E2     textbox x1 | target: position (1) | enabled: 0 of 1');
    expect(text).toMatch(/inside: div \.MuiFormControl-root\n?\s*(E\d+[a-z]*\s+)?\[data-uds-component:text\(9\)\]/);
  });

  it('says what belongs to a date field and what the tool found in its calendar', () => {
    expect(text).toContain('checks: calendar button: found (1), typing allowed: no (1)');
    expect(text).toContain('calendar button: button .MuiButtonBase-root .MuiIconButton-root');
    expect(text).toContain('date 1 of 1 | opened | tool found 31 days');
    expect(text).toContain('most repeated inside, x26: button role=gridcell');
    expect(text).toContain('data-timestamp:digits(13)');
    expect(text).toContain('closed with Escape: yes');
  });

  it('lists what looks like a field and has no kind', () => {
    expect(text).toContain('U1     no kind x1 | target: none (1) | enabled: 1 of 1');
    expect(text).toContain('div role=spinbutton +2 own classes');
  });

  it('says how the items of a list with no kind are built, and how many react to clicks', () => {
    expect(text).toContain('holds, x31: div role=option +1 own class');
    expect(text).toContain('attrs: aria-selected=false data-value:text(10)');
    expect(text).toContain('react to clicks: 31 of 31');
    expect(text).toContain('most repeated inside, x26: button role=gridcell');
  });

  it('starts with a summary that fits one screen', () => {
    const summary = probeSummary(input());
    expect(summary.length).toBeLessThanOrEqual(12);
    expect(summary[0]).toBe('React: yes | Material UI: yes | click handlers readable: yes');
    expect(summary[1]).toBe('Elements a person can use: 19. With a test id: 4 (21%)');
    expect(summary[2]).toBe('Kinds: 9 link, 3 button, 3 textbox, 2 select, 1 date, 1 icon button');
    expect(summary).toContain('date x1: calendar button: found (1), typing allowed: no (1)');
    for (const line of summary) expect(line).not.toContain(String.fromCharCode(160));
    expect(text).not.toContain(String.fromCharCode(160));
  });

  it('leaves the popups out unless they were asked for, and the unknown things out with --only', () => {
    expect(formatProbeReport(input())).not.toContain('POPUPS');
    const only = formatProbeReport(input({ only: 'date', facts: facts({ elements: [date], unknown: [] }) }));
    expect(only).toContain('Only this kind is listed: date');
    expect(only).not.toContain('NOT RECOGNISED');
    expect(formatProbeReport(input({ only: 'otp', facts: facts({ elements: [], unknown: [] }) }))).toContain('The page has no otp.');
  });

  it('says so when a popup did not open or did not close', () => {
    const stuck = formatProbeReport(input({ popups: [{ kind: 'select', position: 2, total: 3, outcome: 'not opened: it is disabled' }, { ...popup, closed: false, popup: { roots: [] } }] }));
    expect(stuck).toContain('P1     select 2 of 3 | not opened: it is disabled');
    expect(stuck).toContain('nothing new appeared on the page');
    expect(stuck).toContain('closed with Escape: no');
  });
});
