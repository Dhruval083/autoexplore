// `autoexplore init`: creates the folder and starter files for a new app.
// A file that already exists is never overwritten.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, DATA_RULES_FILE, SECRETS_FILE, SEED_FILE, workspacePaths } from './workspace.js';

/** The sample `.env` that init writes (B-51). The person copies it to `.env`. */
export const ENV_EXAMPLE_FILE = '.env.example';

const CONFIG = `# Settings for one app. Explained in docs/ARCHITECTURE.md, section 15.
app:
  base url: http://localhost:3000
  login page: /
  home page: /accountsDashboard
  back and reload log out: yes   # the tool then moves only by clicking after login
browser:
  use: chromium            # or: chrome (the installed one)
  show window: yes         # no = headless. --headless and --headed override this per command
  window size: 1440 x 900  # same in both modes, so snapshots match
  block other sites: yes   # requests to hosts other than the app and localhost are stopped in the browser
  allow sites: []          # hosts allowed even so, like cdn.example.com or *.example.com
test id attributes: [data-testid]
targets:
  write fallbacks: when weak   # or: always
timeouts:
  step: 15 seconds
  first visit to an area: 10 seconds   # lazy-loaded parts of the app
  settle quiet time: 300 ms
busy indicators: []          # extra targets that mean "still loading", e.g. [testid=page-loader]
run:
  one at a time: yes
  reuse login across journeys: yes   # no = a fresh login for every journey, same as --fresh-login
  save a trace on failure: yes       # a trace can hold page content; it stays in reports/, out of git
mocks:                       # other answers for chosen API calls; docs/ARCHITECTURE.md, section 18
  e2e folder: ''             # the front end's e2e folder, like ../front-end/e2e, or a full path. Empty: no mocks
  constants file: constant.ts      # in that folder: the API addresses and response codes
  try mocks on: shortest journey   # or: every journey (that makes the mock's call)
  explore new things: yes    # click the new buttons a mock brings and write their journeys. no: leave them
  budget: 30 minutes         # how long one "autoexplore explore" may try mocks
applitools:                  # only "autoexplore run" uploads; docs/ARCHITECTURE.md, section 12
  enabled: no
  mode: ultrafast grid       # or: classic (picture taken on the laptop)
  browsers:                  # ultrafast grid only. Each one is sent for every snapshot: shorten for a quick run
    - chrome 1440 x 900      # a browser (chrome, firefox, safari, edge) and its size
    - chrome 1280 x 720
    - chrome 768 x 1024
    - firefox 1440 x 900
    - firefox 1280 x 720
    - firefox 768 x 1024
    - edge 1440 x 900
    - edge 1280 x 720
    - edge 768 x 1024
    - iPad portrait          # or a phone or tablet, portrait or landscape, drawn in Chrome as that device
    - iPhone XS portrait
    - Pixel 5 portrait
  server url: https://eyesapi.applitools.com   # APPLITOOLS_SERVER_URL in .env or the terminal wins
  team: playground           # the key: APPLITOOLS_API_KEY, else ~/.netrc "machine applitools.playground"
  platform: Web
  app name: My app           # for journeys outside an area folder
  app names: {}              # one line per area, like "Pay & transfer: payOrTransfer"
  test names: journey and screen   # or: screen only
  environment name: ''       # empty: the browser and its size, like chrome1440x900, or iPhoneXS_portrait
  branch: ''
  batch name: ''             # empty: one batch per journey. Set, like SG_ABC1_205: one batch for the whole run
  batch split: area          # with a batch name: one batch per area, like SG_ABC1_205_payAndTransfer. Or: application, no
  tags: {}                   # sent as Applitools properties, like {Country: SG, Release: R1}
  match level: Layout
  accessibility: no          # or: WCAG 2.1 AA, WCAG 2.1 AAA, WCAG 2.0 AA, WCAG 2.0 AAA
  save new tests: yes        # a test with no baseline becomes the baseline
  at once: 15                # Ultrafast Grid tests drawn at the same time
`;

const SEED = `# Starting hints for the explorer. Explained in docs/ARCHITECTURE.md, section 15.
entry points: [Accounts, Pay & transfer, Wealth, Services]   # the top menu items, one area each
do not click:
  - Log out
  - route: /auth/logout
  - external links
  - links that open a new tab
dropdowns:
  pick one at random: [From, To, Payee, Pay from]   # data lists: one option is enough
  try every option: [Choose a card]                # each option leads somewhere else
limits:
  steps per journey: 25
  options to try: 10
  rows per list: 1
  total screens: 600
when stuck: ask            # or: park
ask timeout: 5 minutes
verify new journeys: yes
otp: "123456"
upload file: fixtures/sample-upload.pdf
random seed: 20261206
error words:               # a dialog or page message with one of these is an error screen
  - Something went wrong
  - Try again later
  - Unable to
  - An error occurred
  - An error has occurred
  - Service unavailable
  - Temporarily unavailable
  - Page not found
`;

const DATA_RULES = `# Sample values for form fields. Explained in docs/ARCHITECTURE.md, section 15.
rules:
  - field looks like: [amount, amt]
    use: "25.00"
    invalid: ["0", "-5", "abc", "999999999999"]
  - field looks like: [mobile, phone]
    use: "+6581234567"
  - field looks like: [email]
    use: test.user@example.com
# A rule for one field of one screen wins over the rules above. "autoexplore explore" adds
# these when you fill a form for it. For example:
#  - on screen: Enter payee's details
#    field: Payee city
#    use: Singapore
#  - on screen: Pay a bill
#    field: Bill reference no.
#    use: "12345"
#  - on screen: Pay a bill
#    field: I agree to the terms
#    use: yes
`;

const SECRETS = `# Login and keys for this app. This file is never committed to git.
# Journeys use these values as \${login.username} and \${login.password}.
# The same values can be given as environment variables instead:
# AUTOEXPLORE_LOGIN_USERNAME, AUTOEXPLORE_LOGIN_PASSWORD.
# Replace the two sample values. Until then "autoexplore doctor" reports them.
login:
  username: "YOUR_USERNAME"
  password: "YOUR_PASSWORD"
`;

const LOGIN_FLOW = `# The login flow. The username and password come from secrets.local.yaml.
# If "autoexplore doctor" says it fails on your app, record it again:
#   autoexplore record --flow common/login
flow: Login
steps:
  - open: /
  - on screen: Login
    route: /auth
  - fill: Username
    target: testid=login-form-email-input
    with: \${login.username}
  - fill: Password
    target: testid=login-form-password-input
    with: \${login.password}
  - click: Log in
    target: testid=login-form-login-button
  - on screen: Authentication type
    target: dialog
  - fill: One-time password
    target: dialog > otp[1]
    with: "123124"
  - click: Submit
    target:
      - dialog > button[1]
      - text=Submit
  - on screen: Home
    route: /accountsDashboard
`;

const HOME_FLOW = `# The click that leads back to the home screen between journeys. Never a typed address.
# If "autoexplore doctor" says it fails on your app, record it again:
#   autoexplore record --flow common/go-home --after common/login
flow: Go home
steps:
  - click: Accounts
    target: testid=navbar-link-accounts
  - on screen: Home
    route: /accountsDashboard
`;

const ENV_EXAMPLE = `# Copy this file to .env and fill it in. Never commit .env.
# A line left at its sample value is skipped. Values set in the terminal win over this file.
APPLITOOLS_API_KEY=YOUR_API_KEY
# Dedicated Applitools server only, for example https://yourcompanyeyesapi.applitools.com
APPLITOOLS_SERVER_URL=SERVER_URL
# Only if reading results needs a different key from running tests. AutoExplore does not use it today.
APPLITOOLS_READ_API_KEY=YOUR_API_KEY
HTTPS_PROXY=PROXY_URL
APPLITOOLS_PROXY_AUTH=negotiate
`;

/**
 * The workspace's .gitignore. Reports go to git without their pictures, failure screenshots
 * and traces, which are large and can show account data (B-57).
 */
const GITIGNORE = `# Secrets and machine state stay on this machine.
${SECRETS_FILE}
.env
.autoexplore/
# Reports are kept, but not their pictures, failure screenshots and traces.
reports/**/pictures/
reports/**/failures/
reports/**/traces/
# The copy "autoexplore record" keeps of a journey file it replaced.
*.yaml.bak
`;

/**
 * A one-page PDF for the seed's `upload file`, so a new workspace has a file to upload
 * (B-34). Built here with its byte offsets counted, so no binary file ships with the tool.
 */
export function samplePdf(): string {
  const text = 'BT /F1 18 Tf 72 720 Td (AutoExplore sample upload) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return body;
}

export interface InitResult {
  root: string;
  created: string[];
  kept: string[];
}

export function createWorkspace(folder: string): InitResult {
  const paths = workspacePaths(folder);
  const result: InitResult = { root: paths.root, created: [], kept: [] };
  const relative = (file: string): string => path.relative(paths.root, file) || '.';

  for (const directory of [paths.root, paths.common, paths.generated, paths.manual, paths.guides, paths.reports, path.join(paths.root, 'fixtures')]) {
    mkdirSync(directory, { recursive: true });
  }
  const files: Array<[string, string]> = [
    [paths.configFile, CONFIG],
    [paths.seedFile, SEED],
    [paths.dataRulesFile, DATA_RULES],
    [paths.secretsFile, SECRETS],
    [path.join(paths.common, 'login.yaml'), LOGIN_FLOW],
    [path.join(paths.common, 'go-home.yaml'), HOME_FLOW],
    [path.join(paths.root, ENV_EXAMPLE_FILE), ENV_EXAMPLE],
    [path.join(paths.root, '.gitignore'), GITIGNORE],
    [path.join(paths.root, 'fixtures', 'sample-upload.pdf'), samplePdf()],
  ];
  for (const [file, content] of files) {
    if (existsSync(file)) {
      result.kept.push(relative(file));
    } else {
      writeFileSync(file, content, 'utf8');
      result.created.push(relative(file));
    }
  }
  for (const directory of [paths.generated, paths.manual, paths.guides]) {
    const keep = path.join(directory, '.gitkeep');
    if (!existsSync(keep)) writeFileSync(keep, '', 'utf8');
  }
  return result;
}

export const starterFiles = [CONFIG_FILE, SEED_FILE, DATA_RULES_FILE, SECRETS_FILE];
