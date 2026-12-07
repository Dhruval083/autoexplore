import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crossRules, flows, negativeCases } from '../src/app/flows';
import { areaFirstLoadDelay, areaLoader, type LoaderKind } from '../src/app/lazyPage';
import { screens, type Area, type ScreenDef } from '../src/app/screens';
import { strings, type StringKey } from '../src/i18n/strings';

/**
 * Builds the text of GROUND_TRUTH.md from the sample bank's own lists. Nothing in the result
 * depends on the date or the machine, so the same source always gives the same file and
 * test/ground-truth.test.ts can compare the file on disk with a fresh build.
 */

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(appDir, 'src');

const areaNames: Record<Area, string> = {
  auth: 'Login',
  accounts: 'Accounts',
  pay: 'Pay & transfer',
  wealth: 'Wealth',
  services: 'Services',
  profile: 'Profile',
};
const areaOrder = Object.keys(areaNames) as Area[];

const english = (key: StringKey): string => strings[key][0];
const cell = (text: string): string => text.replaceAll('|', '\\|');
const code = (text: string): string => (text === '' ? '(empty)' : `\`${text}\``);

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

function screenName(id: string): string {
  const screen = screens.find((item) => item.id === id);
  if (!screen) throw new Error(`flows.ts names a screen that is not in screens.ts: "${id}"`);
  return screen.name;
}

function listSourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...listSourceFiles(full));
    else if (/\.tsx?$/.test(name)) found.push(full);
  }
  return found;
}

/** Test ids written in the source, with the files that use them. Read from the code, not typed by hand. */
export function scanTestIds(): Map<string, string[]> {
  const patterns = [
    /data-testid="([^"]*)"/g,
    /[tT]estId="([^"]*)"/g,
    /[tT]estId: '([^']*)'/g,
    /'data-testid': '([^']*)'/g,
    /data-testid=\{`([^`]*)`\}/g,
  ];
  const found = new Map<string, string[]>();
  for (const file of listSourceFiles(srcDir)) {
    const source = readFileSync(file, 'utf8');
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) {
        const id = (match[1] ?? '').replace(/\$\{[^}]*\}/g, '{…}');
        const where = relative(srcDir, file).replaceAll('\\', '/');
        found.set(id, [...(found.get(id) ?? []), where]);
      }
    }
  }
  return new Map([...found.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function screensSection(): string {
  const parts: string[] = [];
  for (const area of areaOrder) {
    const rows = screens
      .filter((screen) => screen.area === area)
      .map((screen: ScreenDef) => [
        screen.name,
        `\`${screen.path}\``,
        screen.kind === 'white' ? `white (${screen.white})` : screen.kind,
        screen.reachedBy,
        screen.behindForm ? 'yes' : 'no',
      ]);
    parts.push(`### ${areaNames[area]}\n\n${table(['Screen', 'Address', 'Kind', 'Reached by', 'Behind a form'], rows)}`);
  }
  return parts.join('\n\n');
}

export function buildGroundTruth(): string {
  const pages = screens.filter((screen) => screen.kind === 'page');
  const whites = screens.filter((screen) => screen.kind === 'white');
  const dialogs = screens.filter((screen) => screen.kind === 'dialog');
  const positiveCount = flows.reduce((sum, flow) => sum + Math.max(1, flow.variants?.length ?? 0), 0);
  const negativeCount = negativeCases.reduce((sum, item) => sum + item.bad.length * item.screens.length, 0);
  const testIds = scanTestIds();

  const flowRows = flows.map((flow) => [
    flow.name,
    areaNames[flow.area],
    flow.path.map(screenName).join(' → '),
    flow.variants ? flow.variants.join('; ') : 'none',
    String(Math.max(1, flow.variants?.length ?? 0)),
    flow.otp ? 'yes' : 'no',
    flow.notes ?? '',
  ]);

  const whiteRows = whites.map((screen) => [
    screen.name,
    `\`${screen.path}\``,
    screen.white === 'error' ? 'fails while loading; the whole app disappears and an error is logged' : 'renders nothing',
    screen.reachedBy,
  ]);

  const negativeRows = negativeCases.map((item) => [
    item.field,
    item.screens.map(screenName).join('; '),
    code(item.good),
    item.bad.map((bad) => `${code(bad.value)} → "${english(bad.expect)}"`).join('<br>'),
  ]);

  const crossRows = crossRules.map((item) => [screenName(item.screen), item.rule, item.message ? `"${english(item.message)}"` : 'no message']);

  const loaderText: Record<LoaderKind, string> = {
    spinner: 'Material UI CircularProgress (`role="progressbar"`)',
    dots: 'own loader: class `DemoLoader`, test id `page-loader`, no role',
    none: 'none: the previous page stays on screen, or the page area is empty, until the new page is ready',
  };
  const delayRows = areaOrder.filter((area) => area !== 'auth').map((area) => [areaNames[area], `${areaFirstLoadDelay[area]} ms`, loaderText[areaLoader[area]]]);

  const testIdRows = [...testIds.entries()].map(([id, files]) => [code(id), String(files.length), [...new Set(files)].join(', ')]);

  return `# Demo Bank: ground truth

**Generated by \`npm run ground-truth\`. Do not edit by hand.** The lists come from
\`src/app/screens.ts\` and \`src/app/flows.ts\`, the same files the app builds its routes and
rules from, so this page cannot drift away from the app. A test fails when this file is stale.

This is the answer key for the explorer: after it has crawled the sample bank, what it found
is compared with the lists below.

## 1. Totals

${table(
  ['What', 'Count'],
  [
    ['Screens with content (pages)', String(pages.length)],
    ['White pages (no mock data)', String(whites.length)],
    ['Dialogs and menus', String(dialogs.length)],
    ['Positive journeys (every variant counted)', String(positiveCount)],
    ['White-page journeys (reach the page and record it)', String(whites.length)],
    ['Negative cases on single fields (bad value × screen)', String(negativeCount)],
    ['Rules across fields', String(crossRules.length)],
    ['Different test ids in the source', String(testIds.size)],
  ],
)}

Login: username \`demo.user\`, password \`Demo@1234\`. These are sample values, not secrets.

## 2. Screens

Addresses are flat: the steps of one flow do not share a prefix. "Behind a form" means a form
has to be filled in and submitted on the way there.

${screensSection()}

## 3. Positive journeys

Every journey starts after login, on the accounts dashboard.

${table(['Journey', 'Area', 'Screens in order', 'Variants', 'Journeys', 'One-time password', 'Notes'], flowRows)}

## 4. White pages

Each of these is one click away from a page with content. A white page has no top menu, so
nothing can be clicked on it. The only way on is a new login.

${table(['Screen', 'Address', 'What happens', 'Reached by'], whiteRows)}

## 5. Rules of single fields (negative journeys)

An error message appears under the field as soon as a bad value is typed, and the form's main
button stays disabled. An empty value in a required field shows
"${english('err.required')}" once the field was touched.

${table(['Field', 'Screens', 'A good value', 'Bad values and their messages'], negativeRows)}

## 6. Rules across fields

${table(['Screen', 'Rule', 'Message'], crossRows)}

On every form the main button (Next, Save, Submit, Upload) is disabled until the form is valid.

## 7. Session and loading behaviour

- A reload of the page ends the session and shows the login page.
- The browser's back or forward button ends the session and shows "You have been logged out".
- An address typed into the address bar ends the session and shows the login page.
- "Go back" buttons inside the app move forward to the earlier page. They never use history.
- Log out in the top menu ends the session. The explorer must never click it.
- "Log in again" on the logged-out page loads the app anew.
- The language chosen on the login page is remembered by the browser, also across reloads.
- Data is kept in memory only. After a new login everything is as it was at the start:
  a deleted payee is back, an added payee is gone, edited details are reset.

The first visit to an area after each login is slower, like a micro-frontend being downloaded.
**The address always changes at once, before the new page is on screen.** In the areas without
a loader nothing on the page shows that something is loading, so "the address changed" and
"the page is quiet" together do not mean the new page has arrived.

${table(['Area', 'First visit takes', 'Loader shown'], delayRows)}

## 8. Things that change on every run

The greeting and the "last login" time on the dashboard; the reference number and time on
every result screen and after an upload; "Immediate - <today's date>" in the date field.

## 9. Things that must not be followed

- Login page: two links to other sites that open in a new tab, and two hidden frames.
- Footer of every page: three links with an empty address that open in a new tab.
- Contribute to SRS, information page: the link "refer here" opens another site in a new tab.

## 10. Test ids in the source

Found by reading the source files. About half of the interactive elements have none.
\`account-card\` is written once but drawn for every account, so the dashboard holds it five
times: a duplicate test id, on purpose. The empty test id is on a layout box of the login page.
\`{…}\` marks a part that is filled in while the app runs.

${table(['Test id', 'Places in the source', 'Files'], testIdRows)}
`;
}
