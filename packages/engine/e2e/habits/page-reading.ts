// Page reading checks (DECISIONS B-34, B-35 and B-42): what the page scripts see in a real
// browser. Run with "cd packages/engine && xvfb-run -a npx tsx e2e/habits/page-reading.ts".
// A tiny server on 127.0.0.1:3296 serves small pages of plain HTML (Material UI class names,
// and React's own records faked by properties named like `__reactFiber$abc`), and the real page
// script is asked what it sees: the kind of a field, the boxes of a code, the options of a
// list, the days of a calendar, what `probe` leaves unrecognised, and a real `pick date` step.
// Each check fails when the fix it guards is undone.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadWorkspace, parseTarget, pickDate } from '../../src/core/index.js';
import type { ActionContext } from '../../src/core/index.js';
import type { FoundElement } from '../../src/core/commands/types.js';
import { launchBrowser, Session } from '../../src/runner/index.js';

const PORT = 3296;
const BASE = `http://127.0.0.1:${PORT}`;

// ------------------------------------------------------------------ the pages

const shell = (body: string, script = ''): string =>
  `<!doctype html><html><head><title>t</title><style>*{box-sizing:border-box}input{height:32px}</style></head><body><div id="root">${body}</div><script>${script}</script></body></html>`;

const ICON = (name: string): string => `<svg data-testid="${name}" width="16" height="16" style="cursor:pointer"><path d="M0 0h16v16z"/></svg>`;
const ADORNMENT = (name: string): string => `<span class="MuiInputAdornment-root" style="cursor:pointer;display:inline-flex;width:24px;height:24px">${ICON(name)}</span>`;

/** Boxes for a code: `count` narrow boxes, optionally with a wide normal text field after the third. */
function otpPage(count: number, box: string, wide = false): string {
  let boxes = '';
  for (let index = 0; index < count; index += 1) {
    boxes += `<div class="MuiInputBase-root"><input id="b${index}" ${box} style="width:40px"></div>`;
    if (wide && index === 2) boxes += `<div class="MuiInputBase-root"><input id="name" type="text" style="width:200px"></div>`;
  }
  return shell(`<div class="MuiBox-root"><div class="MuiBox-root">${boxes}</div></div>`);
}

const field = (inner: string, classes = 'MuiInputBase-root'): string => `<div class="MuiFormControl-root"><div class="${classes}">${inner}</div></div>`;
const NUMERIC = 'inputmode="numeric"';

/** A date field plus whatever `inner` puts in it. */
const dateField = (input: string, opener: string, classes?: string): string => shell(field(input + opener, classes));

const SELECT_BOX = (nativeInput: string): string =>
  shell(
    `<div class="MuiFormControl-root"><div class="MuiInputBase-root" style="position:relative;width:200px"><div id="sel" class="MuiSelect-select" role="combobox" tabindex="0" aria-expanded="false" aria-haspopup="listbox" style="width:180px;height:30px">Choose</div>${nativeInput}</div></div>`,
  );

const LISTBOX_PAGE = shell(
  `<div class="MuiInputBase-root"><div id="sel" class="MuiSelect-select" role="combobox" tabindex="0" aria-expanded="false" aria-haspopup="listbox" style="width:180px;height:30px">Choose</div></div>`,
  `document.getElementById('sel').onclick = () => {
  if (document.getElementById('lb')) return;
  const list = document.createElement('ul');
  list.id = 'lb'; list.setAttribute('role', 'listbox'); list.className = 'MuiList-root';
  list.innerHTML = '<li role="option" class="MuiListSubheader-root" data-value="">Savings accounts</li>'
    + '<li role="option" data-value="a" tabindex="0">Plain one</li>'
    + '<li role="option" data-value="b" aria-readonly="true" tabindex="0">Read-only one</li>'
    + '<li role="option" data-value="c" tabindex="0">Plain two</li>';
  document.body.appendChild(list);
};
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') document.getElementById('lb')?.remove(); });`,
);

interface CalendarOptions {
  cell: 'option' | 'gridcell' | 'button';
  key: 'day' | 'date';
  wrap: 'date' | 'dayjs' | 'number';
  /** How many components up the date is held (0 is the cell's own record). */
  level: number;
  count: number;
  /** Days between the cells; 1 for a calendar. */
  step: number;
  /** Give every cell the same date. */
  same?: boolean;
  /** Draw the cells in a dialog (default) or in a plain part of the page. */
  popup?: boolean;
}

const FAKE = `function fake(el, level, key, value) {
  let node = { memoizedProps: { [key]: value }, return: null };
  for (let index = 0; index < level; index += 1) node = { memoizedProps: {}, return: node };
  el['__reactFiber$abc'] = node;
}
function dayValue(date, wrap) {
  if (wrap === 'date') return date;
  if (wrap === 'number') return date.getTime();
  return { $d: date, valueOf() { return date.getTime(); }, format() { return 'x'; } };
}`;

/** A calendar that is drawn once and stays: for asking `calendar()` what it sees. */
function staticCalendar(o: CalendarOptions): string {
  const tag = o.cell === 'option' ? 'li' : o.cell === 'gridcell' ? 'div' : 'button';
  const holder = o.cell === 'option' ? 'ul' : 'div';
  const roleOfHolder = o.cell === 'option' ? 'listbox' : 'grid';
  const roleOfCell = o.cell === 'button' ? '' : ` role="${o.cell}"`;
  const wrapperOpen = o.popup === false ? '<div class="MuiBox-root">' : '<div role="dialog" class="MuiPopover-root">';
  return shell(
    `${wrapperOpen}<div><button type="button">Year</button><button type="button">Previous</button><button type="button">Next</button></div><${holder} role="${roleOfHolder}" id="grid"></${holder}></div>`,
    `${FAKE}
const grid = document.getElementById('grid');
for (let index = 0; index < ${o.count}; index += 1) {
  const cell = document.createElement('${tag}');
  ${roleOfCell ? `cell.setAttribute('role', '${o.cell}');` : ''}
  cell.textContent = String(index + 1);
  const date = new Date(2030, 0, ${o.same ? 1 : 'index * ' + o.step + ' + 1'});
  fake(cell, ${o.level}, '${o.key}', dayValue(date, '${o.wrap}'));
  grid.appendChild(cell);
}`,
  );
}

/** A date field whose calendar moves by month through its arrows. Opens on January 2030. */
function monthPage(arrows: 'buttons' | 'icons'): string {
  const arrow = (id: string, label: string): string =>
    arrows === 'buttons' ? `<button type="button" id="${id}" aria-label="${label}">${label}</button>` : `<svg id="${id}" width="16" height="16" style="cursor:pointer"><path d="M0 0h16v16z"/></svg>`;
  return shell(
    `${field(`<input id="f" readonly value="">${ADORNMENT('CalendarTodayIcon').replace('<span ', '<span id="open" ')}`)}
<div id="dlg" role="dialog" class="MuiPopover-root" style="display:none"><div class="MuiPickersCalendarHeader-root"><button type="button" id="mode">2030</button>${arrow('prev', 'Previous')}${arrow('next', 'Next')}</div><ul role="listbox" id="days"></ul></div>`,
    `${FAKE}
let year = 2030, month = 0;
const pad = (number) => String(number).padStart(2, '0');
function render() {
  const list = document.getElementById('days'); list.innerHTML = '';
  const total = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= total; day += 1) {
    const cell = document.createElement('li'); cell.setAttribute('role', 'option'); cell.textContent = String(day);
    fake(cell, 2, 'day', dayValue(new Date(year, month, day), 'dayjs'));
    cell.onclick = () => { document.getElementById('f').value = year + '-' + pad(month + 1) + '-' + pad(day); document.getElementById('dlg').style.display = 'none'; };
    list.appendChild(cell);
  }
}
function step(by) { month += by; if (month > 11) { month = 0; year += 1; } if (month < 0) { month = 11; year -= 1; } render(); }
for (const [id, by] of [['prev', -1], ['next', 1]]) {
  const element = document.getElementById(id);
  element.addEventListener('click', () => step(by));
  ${arrows === 'icons' ? "element['__reactProps$abc'] = { onClick() {} };" : ''}
}
document.getElementById('open').onclick = () => { document.getElementById('dlg').style.display = 'block'; };
render();`,
  );
}

const pages: Record<string, string> = {
  // B-34 code boxes
  '/otp-inputmode': otpPage(6, NUMERIC),
  '/otp-tel': otpPage(6, 'type="tel"'),
  '/otp-four': otpPage(4, NUMERIC),
  '/otp-eight': otpPage(8, NUMERIC),
  '/otp-one-wide': shell(`<div class="MuiInputBase-root"><input id="b0" ${NUMERIC} style="width:300px"></div>`),
  '/otp-three': otpPage(3, NUMERIC),
  '/otp-nine': otpPage(9, NUMERIC),
  '/otp-mixed': otpPage(6, NUMERIC, true),
  '/otp-wide-six': shell(`<div><div>${Array.from({ length: 6 }, (_, index) => `<input id="b${index}" ${NUMERIC} style="width:200px">`).join('')}</div></div>`),
  // B-34 date fields
  '/date-icon-empty': dateField('<input id="f" readonly value="">', ADORNMENT('CalendarTodayIcon')),
  '/date-icon-month': dateField('<input id="f" readonly value="">', ADORNMENT('CalendarMonthIcon')),
  '/date-icon-event': dateField('<input id="f" readonly value="">', ADORNMENT('EventIcon')),
  '/date-icon-button': dateField('<input id="f" readonly value="">', `<button type="button" class="MuiIconButton-root" aria-label="Open">${ICON('CalendarTodayIcon')}</button>`),
  '/date-named-button': dateField('<input id="f" value="">', '<button type="button" aria-label="Open">o</button>', 'MuiInputBase-root MuiDateField-root'),
  '/date-inputmode-none': dateField('<input id="f" inputmode="none" value="">', ADORNMENT('CalendarTodayIcon')),
  '/date-typing-allowed': dateField('<input id="f" value="">', ADORNMENT('CalendarTodayIcon')),
  '/date-other-icon': dateField('<input id="f" readonly value="">', ADORNMENT('UpdateIcon')),
  // B-34 dropdown parts
  '/select-native-class': SELECT_BOX('<input class="MuiSelect-nativeInput" aria-hidden="true" tabindex="-1" value="" style="position:absolute;bottom:0;left:0;width:100%;height:20px;opacity:0;pointer-events:none">'),
  '/select-aria-twin': SELECT_BOX('<input aria-hidden="true" tabindex="-1" value="" style="position:absolute;bottom:0;left:0;width:100%;height:20px;opacity:0;pointer-events:none">'),
  '/listbox': LISTBOX_PAGE,
  // B-35 calendars
  '/cal-option-date': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 0, count: 31, step: 1 }),
  '/cal-option-level3': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 3, count: 31, step: 1 }),
  '/cal-gridcell-dayjs': staticCalendar({ cell: 'gridcell', key: 'date', wrap: 'dayjs', level: 2, count: 30, step: 1 }),
  '/cal-button-dayjs': staticCalendar({ cell: 'button', key: 'date', wrap: 'dayjs', level: 1, count: 28, step: 1 }),
  '/cal-seven': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 0, count: 7, step: 1 }),
  '/cal-six': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 0, count: 6, step: 1 }),
  '/cal-payments': staticCalendar({ cell: 'gridcell', key: 'date', wrap: 'date', level: 1, count: 10, step: 12 }),
  '/cal-same-day': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 0, count: 20, step: 1, same: true }),
  '/cal-too-deep': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 5, count: 31, step: 1 }),
  '/cal-not-a-date': staticCalendar({ cell: 'option', key: 'day', wrap: 'number', level: 0, count: 31, step: 1 }),
  '/cal-no-popup': staticCalendar({ cell: 'option', key: 'day', wrap: 'date', level: 0, count: 31, step: 1, popup: false }),
  // B-35 moving between months
  '/months-buttons': monthPage('buttons'),
  '/months-icons': monthPage('icons'),
};

const server = http.createServer((request, response) => {
  const page = pages[new URL(request.url ?? '/', BASE).pathname];
  if (!page) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(page);
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

// ------------------------------------------------------------------ asking the page

const checks: Array<[string, boolean, string]> = [];
const add = (name: string, passed: boolean, detail: string): void => {
  checks.push([name, passed, detail]);
};

const root = mkdtempSync(path.join(tmpdir(), 'page-reading-'));
mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
writeFileSync(
  path.join(root, 'autoexplore.config.yaml'),
  `app:\n  base url: ${BASE}\n  login page: /auth/\n  home page: /home\nbrowser:\n  use: chrome\n  show window: no\ntimeouts:\n  step: 5 seconds\n`,
);
writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');

let session: Session | undefined;
try {
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  session = new Session(workspace.config, choice);
  const live = await session.fresh();
  const { page, inpage } = live;
  const open = async (route: string): Promise<void> => {
    await page.goto(`${BASE}${route}`);
  };
  const segmentsOf = (target: string) => {
    const parsed = parseTarget(target);
    if (!parsed.ok) throw new Error(parsed.message);
    return parsed.target.segments;
  };
  /** The kind the page script gives the element with this id, and its reference. */
  const kindOf = async (route: string, id: string): Promise<{ kind: string | null; ref: number | null }> => {
    await open(route);
    const found = await inpage.call('resolve', segmentsOf(`id=${id}`), 'any');
    if (found.status === 'one') return { kind: found.info.kind, ref: found.ref };
    if (found.status === 'wrong kind') return { kind: found.kind, ref: null };
    return { kind: `(${found.status})`, ref: null };
  };
  const probeOf = async (route: string) => {
    await open(route);
    return inpage.call('probe', { only: null, ownClasses: false });
  };
  const run = async (name: string, body: () => Promise<[boolean, string]>): Promise<void> => {
    try {
      const [passed, detail] = await body();
      add(name, passed, detail);
    } catch (error) {
      add(name, false, error instanceof Error ? (error.stack ?? error.message).split('\n').slice(0, 3).join(' | ') : String(error));
    }
  };

  // ---- B-34: boxes of a one-time password without maxlength
  const positiveCode = async (route: string, count: number): Promise<[boolean, string]> => {
    const { kind, ref } = await kindOf(route, 'b0');
    const boxes = ref === null ? [] : await inpage.call('otpBoxes', ref);
    return [kind === 'otp' && boxes.length === count, `first box is "${kind}", ${boxes.length} boxes found, expected ${count}`];
  };
  const notCode = async (route: string, id = 'b0'): Promise<[boolean, string]> => {
    const { kind, ref } = await kindOf(route, id);
    const boxes = ref === null ? [] : await inpage.call('otpBoxes', ref);
    return [kind === 'textbox' && boxes.length <= 1, `field is "${kind}", ${boxes.length} box(es)`];
  };
  await run('B-34 otp: six narrow boxes with inputmode numeric are one code', () => positiveCode('/otp-inputmode', 6));
  await run('B-34 otp: six narrow boxes with type tel are one code', () => positiveCode('/otp-tel', 6));
  await run('B-34 otp: four boxes are a code', () => positiveCode('/otp-four', 4));
  await run('B-34 otp: eight boxes are a code', () => positiveCode('/otp-eight', 8));
  await run('B-34 otp: one wide numeric field is not a code', () => notCode('/otp-one-wide'));
  await run('B-34 otp: three boxes are not a code', () => notCode('/otp-three'));
  await run('B-34 otp: nine boxes are not a code', () => notCode('/otp-nine'));
  await run('B-34 otp: six narrow boxes with a normal text field among them are not a code', () => notCode('/otp-mixed'));
  await run('B-34 otp: six wide numeric fields are not a code', () => notCode('/otp-wide-six'));

  // ---- B-34: date fields
  const isDate = (expected: 'date' | 'textbox') => (route: string) => async (): Promise<[boolean, string]> => {
    const { kind } = await kindOf(route, 'f');
    return [kind === expected, `field is "${kind}", expected "${expected}"`];
  };
  await run('B-34 date: read-only field with a calendar icon and no value is a date field', isDate('date')('/date-icon-empty'));
  await run('B-34 date: the icon may be CalendarMonthIcon', isDate('date')('/date-icon-month'));
  await run('B-34 date: the icon may be EventIcon', isDate('date')('/date-icon-event'));
  await run('B-34 date: a real button opener with a calendar icon is a date field', isDate('date')('/date-icon-button'));
  await run('B-34 date: a real button opener and a date word in the class is a date field', isDate('date')('/date-named-button'));
  await run('B-34 date: inputmode none without readonly, with a calendar icon, is a date field', isDate('date')('/date-inputmode-none'));
  await run('B-34 date: a field that allows typing, with a calendar icon, is not a date field', isDate('textbox')('/date-typing-allowed'));
  await run('B-34 date: a read-only field with another icon (UpdateIcon) is not a date field', isDate('textbox')('/date-other-icon'));

  // ---- B-34: a clickable part of the input box is never a card
  await run('B-34 card: the clickable calendar adornment inside a field is never a card', async () => {
    const facts = await probeOf('/date-icon-empty');
    const kinds = facts.elements.map((element) => element.kind);
    const cards = kinds.filter((kind) => kind === 'card').length;
    return [cards === 0 && kinds.includes('date'), `kinds found: ${kinds.join(', ')}`];
  });

  // ---- B-34: probe leaves out the hidden twin of a dropdown
  const twinLeftOut = (route: string) => async (): Promise<[boolean, string]> => {
    const facts = await probeOf(route);
    const unknown = facts.unknown.map((element) => element.node.tag + (element.node.classes.length ? `.${element.node.classes.join('.')}` : ''));
    const hasSelect = facts.elements.some((element) => element.kind === 'select');
    return [unknown.length === 0 && hasSelect, `not recognised: ${unknown.join(', ') || 'nothing'}; dropdown found: ${hasSelect}`];
  };
  await run('B-34 probe: the Material UI native input of a dropdown is not listed as not recognised', twinLeftOut('/select-native-class'));
  await run('B-34 probe: an aria-hidden input next to a dropdown is not listed as not recognised', twinLeftOut('/select-aria-twin'));

  // ---- B-34 and B-42: options that cannot be picked
  const optionsOf = async (): Promise<Array<{ value: string | null; enabled: boolean }>> => {
    await open('/listbox');
    const found = await inpage.call('resolve', segmentsOf('id=sel'), 'choose');
    if (found.status !== 'one') throw new Error(`the dropdown was not found: ${found.status}`);
    await page.click('#sel');
    const list = await inpage.call('listboxOptions', found.ref);
    return (list ?? []).map((option) => ({ value: option.value, enabled: option.enabled }));
  };
  await run('B-34 option: an option marked aria-readonly is not enabled', async () => {
    const options = await optionsOf();
    const pick = options.find((option) => option.value === 'b');
    return [pick !== undefined && !pick.enabled, `options: ${JSON.stringify(options)}`];
  });
  await run('B-42 option: a list heading (MuiListSubheader-root) in a listbox is not enabled', async () => {
    const options = await optionsOf();
    const heading = options.find((option) => option.value === '');
    return [options.length === 4 && heading !== undefined && !heading.enabled, `options: ${JSON.stringify(options)}`];
  });
  await run('B-34 option: ordinary options stay enabled', async () => {
    const options = await optionsOf();
    const plain = options.filter((option) => option.value === 'a' || option.value === 'c');
    return [plain.length === 2 && plain.every((option) => option.enabled), `options: ${JSON.stringify(options)}`];
  });

  // ---- B-35: the days of a calendar
  const daysOf = async (route: string) => {
    await open(route);
    return inpage.call('calendar');
  };
  const wholeMonth = (count: number) => async (route: string): Promise<[boolean, string]> => {
    const found = await daysOf(route);
    const days = found?.days ?? [];
    const expected = Array.from({ length: count }, (_, index) => new Date(2030, 0, index + 1).getTime());
    const same = days.length === count && days.every((day, index) => day.time === expected[index]);
    return [same, `${days.length} days found, expected ${count} from 2030-01-01`];
  };
  await run('B-35 calendar: options in a listbox hold a Date in the day prop', () => wholeMonth(31)('/cal-option-date'));
  await run('B-35 calendar: the day prop may be three components up', () => wholeMonth(31)('/cal-option-level3'));
  await run('B-35 calendar: gridcells hold a dayjs-like object in the date prop', () => wholeMonth(30)('/cal-gridcell-dayjs'));
  await run('B-35 calendar: buttons in a grid hold a dayjs-like object', () => wholeMonth(28)('/cal-button-dayjs'));
  await run('B-35 calendar: seven dated cells are enough', () => wholeMonth(7)('/cal-seven'));
  const notCalendar = (route: string) => async (): Promise<[boolean, string]> => {
    const found = await daysOf(route);
    return [found === null, found === null ? 'no calendar found' : `${found.days.length} days found`];
  };
  await run('B-35 calendar: six dated cells are not a calendar', notCalendar('/cal-six'));
  await run('B-35 calendar: a table of payments with dates over months is not a calendar', notCalendar('/cal-payments'));
  await run('B-35 calendar: cells that all share one date are not a calendar', notCalendar('/cal-same-day'));
  await run('B-35 calendar: a date held six components up is not read', notCalendar('/cal-too-deep'));
  await run('B-35 calendar: a plain number in the day prop is not a date', notCalendar('/cal-not-a-date'));
  await run('B-35 calendar: cells that are not inside a dialog or popup are not a calendar', notCalendar('/cal-no-popup'));

  // ---- B-35: moving between months, through the real `pick date` step
  const pick = async (route: string, date: Date): Promise<[boolean, string]> => {
    await open(route);
    const found = await inpage.call('resolve', segmentsOf('id=f'), 'date');
    if (found.status !== 'one') return [false, `the date field was not found: ${found.status}`];
    const handle = await inpage.handle(found.ref);
    const context: ActionContext = { page, inpage, timeoutMs: 5000 };
    const parsed = parseTarget('id=f');
    if (!parsed.ok) throw new Error(parsed.message);
    const element: FoundElement = { ref: found.ref, handle, info: found.info, targetIndex: 0, target: parsed.target };
    await pickDate(context, element, date);
    const value = await page.inputValue('#f');
    const wanted = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return [value === wanted, `the field holds "${value}", expected "${wanted}"`];
  };
  await run('B-35 months: a date two months ahead is reached through the arrow buttons', () => pick('/months-buttons', new Date(2030, 2, 15)));
  await run('B-35 months: a date two months back is reached through the arrow buttons', () => pick('/months-buttons', new Date(2029, 10, 20)));
  await run('B-35 months: a date two months ahead is reached through arrows that are clickable icons', () => pick('/months-icons', new Date(2030, 2, 15)));
} catch (error) {
  add('page reading: the check ran', false, error instanceof Error ? (error.stack ?? error.message) : String(error));
} finally {
  await session?.close();
  rmSync(root, { recursive: true, force: true });
  server.close();
}

console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(ok ? 'PAGE READING CHECK PASSED' : 'PAGE READING CHECK FAILED');
process.exit(ok ? 0 : 1);
