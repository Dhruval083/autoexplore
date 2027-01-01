// Regression checks for B-56: a dropdown that opens a dialog to pick from (a title, a close
// button, a search box, groups that open and close, options as menu items) instead of a list.
// Run with
//   cd packages/engine && xvfb-run -a npx tsx e2e/habits/picker.ts
// A tiny app on 127.0.0.1:3301: a login, a home page, a form whose "To" field is a combobox with
// the stock Material UI Select classes that opens the dialog on MOUSE DOWN (so the click event
// lands on body, as in the real thing), a Reference field, and a Next that turns on when both are
// set and leads to /done. Variants: ?values=1 (options carry data-value), ?nosearch=1 (no search box).
//  a) recorder: real mouse presses and real keys. One select for a pick after a search, for a pick
//     in a group the person opened, by keyboard, by value, by position; nothing for a pick given
//     up (Escape, close button, backdrop); never a step inside the dialog.
//  b) replay:   the recorded steps pass; by position into a shut group; by a single filtered
//     result; no match fails and the dialog is closed; the old style steps fail.
//  c) explorer: a crawl fills the form by itself, and the written journeys replay clean.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';
import { LOGIN_FLOW, loadDataRules, loadSeed, loadWorkspace, type WrittenStep } from '../../src/core/index.js';
import { crawlApp, crawlFiles, emptyCrawl, makeVerifier, planJourneys, writeJourneys } from '../../src/explorer/index.js';
import { Recording, saveRecording } from '../../src/recorder/index.js';
import { JourneyRunner, launchBrowser, Session } from '../../src/runner/index.js';
import { LocalScreenshots } from '../../src/visual/index.js';

const PORT = 3301;
/** The variant links on the home page are shown only to the recorder scenarios. */
let variantLinks = false;

const header = `<header><nav><a data-testid="nav-home" href="/home">Home</a> <button data-testid="nav-logout" onclick="location.href='/auth/'">Log out</button></nav></header>`;
const page = (title: string, body: string, script = ''): string =>
  `<!doctype html><html><head><title>${title}</title><style>
.MuiModal-root{position:fixed;inset:0;z-index:1300}
.MuiBackdrop-root{position:fixed;inset:0;background:rgba(0,0,0,.4)}
.MuiDialog-paper{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:420px;max-height:80vh;overflow:auto;background:#fff;padding:12px}
.MuiSelect-select{display:inline-block;min-width:240px;min-height:24px;border:1px solid #888;padding:4px;cursor:pointer}
li[role=menuitem]{cursor:pointer;padding:4px;list-style:none}
</style></head><body style="margin:0">${header}<main>${body}</main><script>${script}</script></body></html>`;

const GROUPS: Array<{ id: string; title: string; open: boolean; items: Array<[string, string]> }> = [
  { id: 'utilities', title: 'Utilities', open: true, items: [['City Power', 'CP'], ['Island Water', 'IW'], ['Town Council', 'TC']] },
  { id: 'internet', title: 'Internet & TV', open: false, items: [['FibreNet Broadband', 'FB']] },
  { id: 'insurance', title: 'Insurance', open: false, items: [['Harbour Insurance', 'HI']] },
];

/** The picker's page script: behaves like the Material UI Select that opens a dialog (mouse down opens it). */
const pickerScript = (values: boolean, search: boolean): string => `
const GROUPS = ${JSON.stringify(GROUPS)}; const VALUES = ${values}; const SEARCH = ${search};
const field = document.querySelector('[data-testid=to]'); const native = document.querySelector('input.MuiSelect-nativeInput');
const ref = document.getElementById('ref'); const next = document.querySelector('[data-testid=next]');
let modal = null;
function refresh() { next.disabled = !(ref.value !== '' && native.value !== ''); }
ref.addEventListener('input', refresh); refresh();
function close() { if (modal) { navigator.sendBeacon('/closed'); modal.remove(); modal = null; document.removeEventListener('keydown', onKey, true); } }
function onKey(event) { if (event.key === 'Escape') { event.stopPropagation(); close(); field.focus(); } }
function pick(li) { field.textContent = li.textContent; native.value = li.dataset.pick; close(); refresh(); }
function open() {
  if (modal) return;
  modal = document.createElement('div'); modal.className = 'MuiModal-root MuiDialog-root';
  const backdrop = document.createElement('div'); backdrop.className = 'MuiBackdrop-root'; backdrop.addEventListener('click', close);
  const paper = document.createElement('div'); paper.className = 'MuiPaper-root MuiDialog-paper'; paper.setAttribute('role', 'dialog');
  paper.setAttribute('aria-modal', 'true'); paper.setAttribute('aria-labelledby', 'picker-title'); paper.tabIndex = -1;
  paper.innerHTML = '<h2 id="picker-title" class="MuiDialogTitle-root">Billers</h2><button type="button" class="MuiIconButton-root" aria-label="Close">x</button>' +
    (SEARCH ? '<div><input type="text" aria-label="Search billers" data-picker-search></div>' : '');
  paper.querySelector('button').addEventListener('click', close);
  const state = {};
  const groupEls = GROUPS.map((group) => {
    state[group.id] = group.open;
    const root = document.createElement('div'); root.className = 'MuiAccordion-root' + (group.open ? ' Mui-expanded' : '');
    const summary = document.createElement('button'); summary.type = 'button'; summary.className = 'MuiAccordionSummary-root';
    summary.setAttribute('aria-expanded', String(group.open)); summary.setAttribute('aria-controls', 'region-' + group.id); summary.textContent = group.title;
    const region = document.createElement('div'); region.setAttribute('role', 'region'); region.id = 'region-' + group.id; region.hidden = !group.open;
    const list = document.createElement('ul'); list.setAttribute('role', 'menu');
    for (const [name, value] of group.items) {
      const li = document.createElement('li'); li.setAttribute('role', 'menuitem'); li.tabIndex = 0; li.textContent = name; li.dataset.pick = value;
      if (VALUES) li.setAttribute('data-value', value);
      li.addEventListener('click', () => pick(li));
      li.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); pick(li); } });
      list.appendChild(li);
    }
    region.appendChild(list); root.append(summary, region);
    function show() { root.classList.toggle('Mui-expanded', state[group.id]); summary.setAttribute('aria-expanded', String(state[group.id])); region.hidden = !state[group.id]; }
    summary.addEventListener('click', () => { state[group.id] = !state[group.id]; show(); });
    paper.appendChild(root);
    return { group, root, region, show, state };
  });
  const box = paper.querySelector('input');
  if (box) box.addEventListener('input', () => {
    const query = box.value.trim().toLowerCase();
    for (const entry of groupEls) {
      let any = false;
      for (const li of entry.region.querySelectorAll('li')) { const hit = query === '' || li.textContent.toLowerCase().includes(query); li.hidden = !hit; if (hit) any = true; }
      if (query === '') { entry.root.style.display = ''; entry.show(); }
      else if (any) { entry.root.style.display = ''; entry.root.classList.add('Mui-expanded'); entry.region.hidden = false; }
      else { entry.root.style.display = 'none'; entry.root.classList.add('Mui-expanded'); }
    }
  });
  modal.append(backdrop, paper); document.body.appendChild(modal);
  document.addEventListener('keydown', onKey, true);
  (box || paper).focus();
}
field.addEventListener('mousedown', (event) => { if (event.button !== 0) return; event.preventDefault(); field.focus(); open(); });
field.addEventListener('keydown', (event) => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); open(); } });
`;

const pages: Record<string, (query: URLSearchParams) => string> = {
  '/home': () =>
    page(
      'Home',
      `<h1>Home</h1><button data-testid="open-form" onclick="location.href='/pay'">Open the form</button>${
        variantLinks
          ? ` <button data-testid="open-form-values" onclick="location.href='/pay?values=1'">Open the form, values</button> <button data-testid="open-form-nosearch" onclick="location.href='/pay?nosearch=1'">Open the form, no search</button>`
          : ''
      }`,
    ),
  '/pay': (query) =>
    page(
      'Pay a biller',
      `<h1>Pay a biller</h1>
<div class="MuiFormControl-root"><label id="to-label">To</label><div data-testid="to" role="combobox" tabindex="0" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="to-label" class="MuiSelect-select">Choose</div><input class="MuiSelect-nativeInput" aria-hidden="true" tabindex="-1" value="" style="position:absolute;opacity:0;pointer-events:none;width:1px"></div>
<div class="MuiFormControl-root"><label for="ref">Reference</label><input id="ref" name="ref" data-testid="ref"></div>
<button class="MuiButton-contained" data-testid="next" disabled onclick="location.href='/done'">Next</button>`,
      pickerScript(query.has('values'), !query.has('nosearch')),
    ),
  '/done': () => page('Done', '<h1>Done</h1><p>Paid.</p>'),
};

/** How many times a page told the server that its dialog closed (a beacon from the page's close function). */
let closedCount = 0;

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/closed') {
    closedCount += 1;
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === '/auth/' || url.pathname === '/auth') {
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<!doctype html><html><head><title>Login</title></head><body><main><input id="username" aria-label="Username"><input id="password" type="password" aria-label="Password"><button id="loginButton" onclick="location.href='/home'">Log in</button></main></body></html>`);
    return;
  }
  const make = pages[url.pathname];
  if (!make) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' }).end(make(url.searchParams));
});
await new Promise<void>((resolve) => server.listen(PORT, '127.0.0.1', resolve));

function workspaceFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'b56-picker-'));
  mkdirSync(path.join(root, 'journeys', 'common'), { recursive: true });
  writeFileSync(
    path.join(root, 'autoexplore.config.yaml'),
    `app:
  base url: http://localhost:${PORT}
  login page: /auth/
  home page: /home
browser:
  use: chrome
  show window: no
timeouts:
  step: 3 seconds
  first visit to an area: 4 seconds
  settle quiet time: 200 ms
`,
  );
  writeFileSync(path.join(root, 'secrets.local.yaml'), 'login:\n  username: demo.user\n  password: Demo@1234\n');
  writeFileSync(path.join(root, 'explore.seed.yaml'), 'entry points: [Home]\ndo not click:\n  - Log out\nwhen stuck: park\nverify new journeys: yes\notp: "123456"\nrandom seed: 7\n');
  writeFileSync(
    path.join(root, 'journeys', 'common', 'login.yaml'),
    `flow: Log in
steps:
  - open: /auth/
  - fill: Username
    target: id=username
    with: \${login.username}
  - fill: Password
    target: id=password
    with: \${login.password}
  - click: Log in
    target: id=loginButton
  - on screen: Home
    route: /home
`,
  );
  writeFileSync(
    path.join(root, 'journeys', 'common', 'go-home.yaml'),
    `flow: Go to the home screen
steps:
  - click: Home
    target: testid=nav-home
  - on screen: Home
    route: /home
`,
  );
  return root;
}

const lines: string[] = [];
const checks: Array<[string, boolean, string]> = [];
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function open(root: string) {
  const workspace = loadWorkspace(root);
  const choice = await launchBrowser(workspace.config, true);
  const session = new Session(workspace.config, choice);
  const runner = new JourneyRunner({ workspace, session, visual: new LocalScreenshots(), freshLogin: false, noVisual: true, reportFolder: path.join(root, 'report'), log: () => undefined });
  return { workspace, session, runner };
}

/** A step as a short line: the command, its name, its targets and its detail lines. */
const lineOf = (step: WrittenStep): string =>
  `${step.command}${step.name ? `: ${step.name}` : ''}${step.targets.length > 0 ? ` @ ${step.targets.join(' | ')}` : ''}${Object.entries(step.details).map(([key, value]) => ` [${key}=${value}]`).join('')}`;
const selects = (steps: WrittenStep[]): WrittenStep[] => steps.filter((step) => step.command === 'select');
const insideDialog = (steps: WrittenStep[]): WrittenStep[] => steps.filter((step) => step.targets.some((target) => target.startsWith('dialog')) || (step.command === 'on screen' && (step.details['route'] === undefined) && step.targets.some((target) => target.startsWith('dialog'))));
const fillsOrClears = (steps: WrittenStep[]): string[] => steps.filter((step) => step.command === 'fill' || step.command === 'clear').map(lineOf);

// ---- helpers that play a person: a real mouse press on the field, real typing, real keys

async function pressField(page: Page): Promise<void> {
  const found = await page.locator('[data-testid="to"]').boundingBox();
  if (!found) throw new Error('the To field is not shown');
  await page.mouse.move(found.x + found.width / 2, found.y + found.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.up();
  await page.locator('[role="dialog"]').waitFor();
  await page.waitForTimeout(500);
}

/** Logs in with the runner, starts a Recording on the home page, lets `drive` play the person, and answers the steps. */
async function recordWith(drive: (page: Page) => Promise<void>): Promise<WrittenStep[]> {
  variantLinks = true;
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const reached = await runner.tryFlows([LOGIN_FLOW], true);
    if (!reached.ok) throw new Error(`login failed: ${reached.failure.message}`);
    const { context, page, inpage } = session.current;
    const recording = await Recording.start({
      context,
      page,
      inpage,
      kind: 'journey',
      writeFallbacks: workspace.config.targets.writeFallbacks,
      secretNameFor: (text) => workspace.values.secretNameFor(text),
      nameFirstScreen: true,
    });
    await drive(page);
    await page.waitForTimeout(900);
    const result = await recording.stop();
    return result.steps;
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
    variantLinks = false;
  }
}

const failed = (what: string, error: unknown): void => {
  checks.push([`${what}: the check ran`, false, error instanceof Error ? (error.stack ?? error.message) : String(error)]);
};

async function openForm(page: Page, testId: string): Promise<void> {
  await page.locator(`[data-testid="${testId}"]`).click();
  await page.locator('[data-testid="to"]').waitFor();
  await page.waitForTimeout(700);
}

async function finishForm(page: Page): Promise<void> {
  await page.locator('[data-testid="ref"]').click();
  await page.keyboard.type('12345678', { delay: 25 });
  await page.locator('[data-testid="next"]').click();
  await page.waitForURL('**/done');
}

/** The checks every recording of a pick must pass: one select on the field, nothing in the dialog. */
function oneSelect(what: string, steps: WrittenStep[], detail: [string, string]): void {
  const found = selects(steps);
  const one = found.length === 1 ? found[0] : undefined;
  checks.push([`B-56 recorder ${what}: exactly one select, on the To field, with ${detail[0]}: ${detail[1]}`, one !== undefined && one.targets[0] === 'testid=to' && one.details[detail[0]] === detail[1], `selects: ${found.map(lineOf).join(' | ') || '(none)'}`]);
  checks.push([`B-56 recorder ${what}: no step targets the dialog and no screen is written for it`, insideDialog(steps).length === 0 && steps.filter((step) => step.command === 'on screen').every((step) => step.details['route'] !== undefined), `steps: ${steps.map(lineOf).join(' | ')}`]);
}

// ---- a) the recorder

let searchSteps: WrittenStep[] = [];
try {
  searchSteps = await recordWith(async (page) => {
    await openForm(page, 'open-form');
    await pressField(page);
    await page.locator('[data-picker-search]').click();
    await page.keyboard.type('Water', { delay: 30 });
    await page.waitForTimeout(300);
    await page.locator('li[role="menuitem"]:visible', { hasText: 'Island Water' }).click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await finishForm(page);
  });
  lines.push('--- a) search then pick', ...searchSteps.map(lineOf));
  oneSelect('search then pick', searchSteps, ['search', 'Island Water']);
  checks.push(['B-56 recorder search then pick: the search box is no fill and no clear', fillsOrClears(searchSteps).length === 1 && fillsOrClears(searchSteps)[0]?.startsWith('fill: Reference') === true, `fills: ${fillsOrClears(searchSteps).join(' | ')}`]);
} catch (error) {
  failed('B-56 recorder search then pick', error);
}

try {
  const group = await recordWith(async (page) => {
    await openForm(page, 'open-form');
    await pressField(page);
    await page.locator('button.MuiAccordionSummary-root', { hasText: 'Insurance' }).click();
    await page.waitForTimeout(300);
    await page.locator('li[role="menuitem"]:visible', { hasText: 'Harbour Insurance' }).click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await finishForm(page);
  });
  lines.push('--- a) open a shut group then pick', ...group.map(lineOf));
  oneSelect('shut group then pick', group, ['search', 'Harbour Insurance']);
} catch (error) {
  failed('B-56 recorder shut group', error);
}

for (const [name, giveUp] of [
  ['Escape', async (page: Page) => page.keyboard.press('Escape')],
  ['the close button', async (page: Page) => page.locator('button[aria-label="Close"]').click()],
  ['a click on the backdrop', async (page: Page) => page.mouse.click(10, 10)],
] as const) {
  try {
    const nothing = await recordWith(async (page) => {
      await openForm(page, 'open-form');
      await pressField(page);
      await page.locator('[data-picker-search]').click();
      await page.keyboard.type('Town', { delay: 30 });
      await giveUp(page);
      await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      await page.waitForTimeout(400);
      // Back on the form, nothing was picked: the form is left by Home, so Next stays off.
      await page.locator('[data-testid="nav-home"]').click();
      await page.locator('[data-testid="open-form"]').waitFor();
    });
    lines.push(`--- a) given up with ${name}`, ...nothing.map(lineOf));
    checks.push([`B-56 recorder: giving up with ${name} writes no select, no fill, no clear and nothing for the dialog`, selects(nothing).length === 0 && fillsOrClears(nothing).length === 0 && insideDialog(nothing).length === 0 && nothing.every((step) => step.command !== 'press'), `steps: ${nothing.map(lineOf).join(' | ')}`]);
  } catch (error) {
    failed(`B-56 recorder giving up with ${name}`, error);
  }
}

try {
  const keyboard = await recordWith(async (page) => {
    await openForm(page, 'open-form');
    await page.focus('[data-testid="to"]');
    await page.keyboard.press('ArrowDown');
    await page.locator('[role="dialog"]').waitFor();
    await page.waitForTimeout(500);
    await page.locator('li[role="menuitem"]', { hasText: 'Town Council' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await finishForm(page);
  });
  lines.push('--- a) keyboard', ...keyboard.map(lineOf));
  oneSelect('keyboard', keyboard, ['search', 'Town Council']);
} catch (error) {
  failed('B-56 recorder keyboard', error);
}

try {
  const values = await recordWith(async (page) => {
    await openForm(page, 'open-form-values');
    await pressField(page);
    await page.locator('li[role="menuitem"]:visible', { hasText: 'City Power' }).click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await finishForm(page);
  });
  lines.push('--- a) values variant', ...values.map(lineOf));
  oneSelect('values variant', values, ['option', 'value=CP']);
} catch (error) {
  failed('B-56 recorder values variant', error);
}

try {
  const nosearch = await recordWith(async (page) => {
    await openForm(page, 'open-form-nosearch');
    await pressField(page);
    await page.locator('button.MuiAccordionSummary-root', { hasText: 'Insurance' }).click();
    await page.waitForTimeout(300);
    await page.locator('li[role="menuitem"]:visible', { hasText: 'Harbour Insurance' }).click();
    await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
    await finishForm(page);
  });
  lines.push('--- a) no search box variant', ...nosearch.map(lineOf));
  oneSelect('no search box', nosearch, ['option', '5']);
} catch (error) {
  failed('B-56 recorder no search box', error);
}

// ---- b) replay

try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const saved = (name: string, steps: WrittenStep[]): { id: string; file: string } => {
      const result = saveRecording({ workspace, kind: 'journey', name, use: [LOGIN_FLOW], before: [], steps });
      return { id: name, file: result.file };
    };
    const journey = (name: string, steps: string): { id: string; file: string } => {
      const file = path.join(root, 'journeys', 'manual', `${name}.yaml`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, `journey: ${name}\nuse: common/login\n\nsteps:\n  - on screen: Home\n    route: /home\n  - click: Open the form\n    target: testid=open-form\n  - on screen: Pay a biller\n    route: /pay\n${steps}`);
      return { id: name, file };
    };
    const field = '    target: testid=to\n';
    const finish = '  - fill: Reference\n    target: testid=ref\n    with: "12345678"\n  - click: Next\n    target: testid=next\n  - on screen: Done\n    route: /done\n';
    const describe = (result: Awaited<ReturnType<typeof runner.runJourney>>): string => `${result.status}${result.failure ? `: ${result.failure.reason}: ${result.failure.message} ${result.failure.detail.join(' ')}` : ''}`;

    if (searchSteps.length > 0) {
      const recorded = await runner.runJourney(saved('recorded/search', searchSteps));
      checks.push(['B-56 replay: the recorded steps pass', recorded.status === 'passed', describe(recorded)]);
    } else checks.push(['B-56 replay: the recorded steps pass', false, 'nothing was recorded']);

    const position = await runner.runJourney(journey('position', `  - select: To\n${field}    option: 5\n${finish}`));
    checks.push(['B-56 replay: option 5, an item in a shut group, passes', position.status === 'passed', describe(position)]);

    const value = await runner.runJourney(journey('by-search', `  - select: To\n${field}    search: island water\n${finish}`));
    checks.push(['B-56 replay: search with the words in other case passes', value.status === 'passed', describe(value)]);

    const single = await runner.runJourney(journey('single', `  - select: To\n${field}    search: Harbour\n${finish}`));
    checks.push(['B-56 replay: search with no exact match but a single result left passes', single.status === 'passed', describe(single)]);

    closedCount = 0;
    const none = await runner.runJourney(journey('none', `  - select: To\n${field}    search: Nonexistent Biller\n${finish}`));
    const noneText = describe(none);
    // The runner starts a fresh login after a failure, so the page is gone by now: the page's own close function told the server.
    checks.push(['B-56 replay: after the failed search the dialog was closed by the step (the page said so)', closedCount === 1, `closed ${closedCount} time(s)`]);
    checks.push(['B-56 replay: search with no match fails with the reason', none.status === 'failed' && /No option in the dialog reads|shows no options/.test(noneText), noneText]);
    closedCount = 0;
    const several = await runner.runJourney(journey('several', `  - select: To\n${field}    search: ou\n${finish}`));
    const severalText = describe(several);
    checks.push(['B-56 replay: search with several results and no exact one fails and lists them', several.status === 'failed' && /No option in the dialog reads/.test(severalText) && severalText.includes('Town Council') && severalText.includes('Harbour Insurance'), severalText]);
    checks.push(['B-56 replay: after that failure the dialog was closed too', closedCount === 1, `closed ${closedCount} time(s)`]);

    const old = await runner.runJourney(journey('old-style', `  - clear: Search billers\n    target: dialog > textbox[1]\n  - click: Island Water\n    target: dialog > menu item[2]\n${finish}`));
    checks.push(['B-56 replay: the old style steps (clear and click inside the dialog) fail, as the original bug did', old.status === 'failed' && (old.failure?.step.command === 'clear' || old.failure?.step.command === 'click'), describe(old)]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-56 replay', error);
}

// ---- c) the explorer

function filesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}


try {
  const root = workspaceFolder();
  const { workspace, session, runner } = await open(root);
  try {
    const seed = loadSeed(workspace.paths.seedFile);
    const rules = loadDataRules(workspace.paths.dataRulesFile);
    const files = crawlFiles(workspace.paths.state);
    const crawl = emptyCrawl(null);
    await crawlApp({ workspace, seed, rules, session, runner, files, crawl, budgetMs: 3 * 60_000, maxJourneys: null, whenStuck: 'park', helper: null, log: (line) => lines.push(line), stopRequested: () => false });
    const routes = new Set(Object.values(crawl.states).map((state) => crawl.screens[state.screen]?.route ?? ''));
    checks.push(['B-56 explorer: a crawl from home fills the form by itself and reaches /done', routes.has('/done') && crawl.stuck.length === 0, `routes ${Array.from(routes).sort().join(' ')}; ${crawl.stuck.length} parked`]);

    // The explorer counted the dialog's options (all of them, in page order, those in shut groups too) before it picked.
    const choices = Object.values(crawl.screens).filter((screen) => screen.route === '/pay').flatMap((screen) => screen.form?.choices ?? []);
    checks.push(['B-56 explorer: it counted the 5 options of the To dialog, those in shut groups too', choices.some((choice) => choice.label === 'To' && choice.options === 5), `choices: ${choices.map((choice) => `${choice.label}=${choice.options}`).join(', ') || '(none)'}`]);

    crawl.journeys = await writeJourneys({ workspace, crawl, journeys: planJourneys(crawl), verify: makeVerifier({ workspace, seed, session, runner, crawl }), retire: false, log: (line) => lines.push(line) });
    const written = filesUnder(workspace.paths.generated).filter((file) => file.endsWith('.yaml')).map((file) => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
    lines.push('--- c) journeys', ...written.map((entry) => entry.file));
    const form = written.find((entry) => /route: \/pay/.test(entry.text) && entry.text.includes('click: Next'));
    checks.push(['B-56 explorer: the written journey holds a select on the To field (testid=to)', form !== undefined && /- select:[^\n]*\n\s+target:[^\n]*testid=to\b/.test(form.text), form ? form.text : `no journey; files: ${written.map((entry) => entry.file).join(' ')}`]);
    const outcomes = crawl.journeys ?? [];
    checks.push(['B-56 explorer: every written journey was verified by a replay', outcomes.length > 0 && !written.some((entry) => /_unverified/.test(entry.file)), outcomes.map((outcome) => outcome.status).join(', ')]);
    const replays: string[] = [];
    for (const entry of written.filter((one) => /^journeys\/generated\/[^_]/.test(one.file))) {
      const result = await runner.runJourney({ id: entry.file, file: path.join(root, entry.file) });
      if (result.status !== 'passed') replays.push(`${entry.file}: ${result.status} ${result.failure?.message ?? ''}`);
    }
    checks.push(['B-56 explorer: the written journeys replay clean', written.length > 0 && replays.length === 0, replays.length === 0 ? `${written.length} journeys` : replays.join('; ')]);
  } finally {
    await session.close();
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failed('B-56 explorer', error);
}

server.close();
await sleep(50);

console.log('--- log');
for (const line of lines) console.log(line);
console.log('--- checks');
let ok = true;
for (const [name, passed, detail] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
  if (!passed) ok = false;
}
console.log(`${checks.filter((check) => check[1]).length} of ${checks.length} checks passed.`);
console.log(ok ? 'PICKER CHECK PASSED' : 'PICKER CHECK FAILED');
process.exit(ok ? 0 : 1);
