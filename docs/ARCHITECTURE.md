# Architecture

Status: approved by the owner on 7 Dec 2026. Items marked **(confirm on real app)** are
assumptions from stock Material UI that must be checked on the bank machine.

## 1. Goal and constraints

Build a tool that walks a React + Material UI app on localhost by itself, writes one readable
YAML file per journey, and replays any journey later to catch regressions.

| Constraint | Consequence for the design |
|---|---|
| No AI, enterprise data stays local | Rules, heuristics and a seeded random generator only |
| Multilingual app, language set by a toggle | Targets are text-free wherever possible; visible text is only the last resort and is always flagged |
| About half the elements have a test id | Fallback targets, a locator ladder, and a missing-test-id worklist |
| 1,500 to 2,000 journeys, positive and negative | One self-contained file per journey, resumable long runs |
| Flat, non-hierarchical routes, clickable cards | Explore a graph of screens found by clicking, not a URL tree |
| Form-heavy | Rule-based form filler with a validity check and a stuck queue |
| Mock missing for some pages (fully white) | Blank detection, skip, and a coverage list |
| About 5% human help | Seed file up front, a person asked when the explorer is stuck, recorder for anything else. Everything expected from a person is listed in `docs/HUMAN_EFFORT.md` |
| Laptop now, CI later | Everything is a CLI command; the web control center is a thin layer |
| Works with any localhost site | Tool code and per-app workspace are separate folders |

## 2. The big picture

```
        Control Center (local web page on 127.0.0.1)
  explore · stuck queue · journeys · run · record · guides · reports · settings · help
                               |  calls the same functions as
                              CLI   autoexplore <command>
                               |
   +-----------+-----------+---+--------+-----------+-----------+
   |           |           |            |           |           |
Explorer   Recorder   Guide compiler  Runner     Reporter    Visual
(crawl)    (by hand)  (waypoints)    (replay)   (HTML+data) (screenshot, Applitools)
   |           |           |            |           |           |
   +-----------+-----------+-----+------+-----------+-----------+
                                 |
        Mocks: mocks.yaml, the front end's API names and answers (18)
                                 |
        Core: YAML model and command registry, selector engine,
        MUI adapters, fingerprint, settle, config
                                 |
              Playwright  ->  Chromium  ->  http://localhost:<port>
```

Dependency rules, enforced by a lint rule and by a test:

| Module | May import |
|---|---|
| `core` | nothing else in the engine |
| `report` | `core` |
| `visual` | `core` |
| `mocks` | `core` |
| `runner` | `core`, `visual`, `report`, `mocks` |
| `recorder` | `core` |
| `explorer` | `core`, `mocks`, `runner` (to replay a path, to verify journeys and to try mocks) |
| `guide` | `core`, `runner`, `explorer/forms` |
| `server` | everything except `cli` |
| `cli` | everything |

The runner must work with the explorer deleted.

The table lives once, in `packages/engine/boundaries.config.js`. `eslint.config.js` builds the
lint rule from it and `packages/engine/test/boundaries.test.ts` reads every import and checks
it against the same table, so the two cannot disagree (B-02). Change the table there, and
this section with it.

## 3. Tech stack

| Area | Choice | Why |
|---|---|---|
| Language | TypeScript, strict mode, Node 24 LTS or newer (the bank machine has it, D-28) | Chosen on technical merit, see "Why TypeScript" below. That the team knows it is a bonus |
| Browser driver | Playwright library (not the Playwright Test runner) | One engine shared by explorer, recorder and runner; full control of sequencing and reports |
| Browser | Chromium bundled with Playwright, or installed Chrome via `channel: chrome` | The second option avoids a browser download on a locked-down machine. When the one named in the config cannot be started the tool tries the other and says so |
| YAML | `yaml` package with a text-only schema | Keeps comments on rewrite; `25.00` stays `25.00`, `yes` stays `yes` |
| Validation | `zod` schemas built from the command registry | Friendly errors with line numbers and "did you mean" |
| CLI | `commander` | Small and standard |
| Control center | Fastify + WebSocket server, React + Vite + Material UI page | Local only; live progress |
| Tests | Vitest for units, the mock bank for end-to-end | Fast feedback |
| Visual | `@applitools/eyes-playwright`, Ultrafast Grid by default, classic as a setting | Bank already has Applitools and expects Ultrafast Grid checkpoints (D-41): a DOM snapshot is uploaded and Applitools draws the page on its servers |

Versions are pinned to exact numbers in the `package.json` files (B-01). Pinned on 7 Dec 2026:

| Used for | Package and version |
|---|---|
| Language and checks | `typescript` 6.0.3, `eslint` 10.16.0, `typescript-eslint` 8.74.0 |
| Tests and scripts | `vitest` 5.1.2, `tsx` 4.23.15 |
| Browser driver | `playwright` 1.65.2 |
| Engine (added in Phase 2) | `yaml` 2.9.1, `zod` 4.6.7, `commander` 15.1.0 |
| Sample bank | `react` and `react-dom` 18.3.1, `react-router` 7.18.7, `@mui/material` 6.5.0, `@emotion/react` 11.14.0, `@emotion/styled` 11.14.1, `vite` 8.4.1 |

The sample bank stays on React 18, React Router 7 and Material UI 6 on purpose, because that
is what the real app runs (SITE_NOTES section 1), even though newer major versions exist.
TypeScript stays on 6.0 until `typescript-eslint` supports 7. Fastify and the Applitools
package are added in the phase that first uses them.

Development works on Node 22.12 or newer. The target is Node 24 LTS, and the checks were run
on 24.23.0.

### Why TypeScript, and not only because the team uses it

1. **The hardest part of the explorer runs inside the web page**: finding clickable cards,
   reading React's props, building fingerprints, recording clicks. Code that runs inside a
   page has to be JavaScript. With TypeScript the in-page code and the outside code are one
   language with shared types and one test setup. In Python that part would still be
   JavaScript, carried around as text inside Python files.
2. **Playwright is written in TypeScript and Node is its primary interface.** The Python, Java
   and .NET versions drive the same Node engine underneath.
3. **One language end to end**: engine, in-page scripts, control center page and the sample
   bank are all TypeScript, like the target app itself.
4. **Browser work is event-driven** (network, page changes, live updates to the control
   center), which is what Node is built around.
5. **Nothing extra to install on the bank machine**: a React team already has Node and npm.

Python would be the better choice if the tool needed data science or machine learning. It
needs neither, since AI is ruled out.

## 4. Repository layout

```
AutoExplore/
  CLAUDE.md
  README.md
  docs/
    ARCHITECTURE.md  YAML_COMMANDS.md  CLI_COMMANDS.md  PLAN.md  DECISIONS.md
    SITE_NOTES.md  OPEN_QUESTIONS.md  HUMAN_EFFORT.md
  packages/
    engine/
      bin/autoexplore.js  what `npx autoexplore` starts; loads the TypeScript source directly
      src/
        core/
          commands/       command registry: one file per YAML command, and the help-page generator
          yaml/           parse, validate, lint checks, retarget (keeps comments), journey writer
          selectors/      target grammar, locator ladder, resolver
          inpage/         scripts injected into the page: kinds, finding, page state (script.ts);
                          targets and labels of an element (ladder.ts); structure facts for `probe` (probe.ts)
          adapters/       one file per Material UI component kind
          settle/         wait-until-quiet logic, blank detection
          config/         config, seed, data rules, secrets loading, `init`
        mocks/            mocks.yaml, the API names and codes of the front end's constant.ts, the
                          answers (18); draft/: `autoexplore mocks`, which reads the team's tests
        runner/           executor, session and login, failure classifier, run state, doctor,
                          probe (probe.ts) and its text report (probe-report.ts)
        explorer/
          crawl.ts        the crawl loop (7.13); coverage.ts: coverage report and worklist
          graph/          states, screens, actions, fingerprints, frontier, save and resume
          actions/        page script that finds what can be clicked; do-not-click rules
          forms/          field detection, value ladder, validity check, stuck queue (stuck.ts) (Phase 5)
          journeys/       path to YAML, naming, negative variants, verification (Phase 5)
          mocks/          tries mocks on journeys after the default pass, and explores what they bring (18.5, 18.6)
        recorder/         page listener, step builder, the recording session
        guide/            waypoint compiler
        report/           HTML report, coverage, test-id worklist, JUnit
        visual/           screenshot provider; applitools/: the Applitools provider (12)
        cli/              commander entry points
        server/           local API + WebSocket for the control center
      test/               unit tests, no browser (npm test)
      e2e/                exit checks that drive the real command in a real browser (npm run e2e),
                          with their fixture journeys, and drivers/: scripts that play the person
                          for the recorder's checks (B-27); habits/: two small apps that behave
                          like the bank app at Checkpoint B (npm run e2e:habits, B-42)
      boundaries.config.js  who may import whom (drives the lint rule and a test)
  apps/
    control-center/       React + Vite + MUI page (placeholder until Phase 8)
    mock-bank/            sample bank app for development (neutral branding)
      GROUND_TRUTH.md     generated answer key: every screen, journey and rule
      src/
        app/              screens.ts and flows.ts (the two lists everything is built from),
                          routes, lazy loading, session, language
        components/       ds/ (the bank's own dropdown, date picker, text field, OTP dialog,
                          cards, loaders), form/, flow/ (review and result screens), shell/
        data/             mock data, field rules, in-memory store
        i18n/             every text in English and Chinese
        pages/            one folder per area: auth, accounts, pay, wealth, services, profile, misc
      scripts/            builds GROUND_TRUTH.md
      test/               unit tests: lists, rules, texts, answer key up to date
      e2e/                browser check of the sample bank itself (npm run mock:e2e)
  workspaces/
    mock-bank/            workspace for the sample app, committed, used by end-to-end tests:
                          config, seed, data rules, the two shared flows and five journeys
  vendor/                 git-ignored: the prebuilt `kerberos` file for the bank's proxy login (12)
  package.json  eslint.config.js  vitest.config.ts  tsconfig.base.json
```

## 5. Workspace layout (one per target app)

The workspace for the real bank app lives outside this repository, in its own folder.

```
<workspace>/
  autoexplore.config.yaml     base URL, browser, timeouts, test-id attribute names, Applitools settings
  explore.seed.yaml           entry points, do-not-click list, dropdown rules, limits
  data-rules.yaml             field value rules: shipped defaults + overrides + fixes learned from the stuck queue
  secrets.local.yaml          login password (git-ignored)
  mocks.yaml                  other answers for chosen API calls, by name (18)
  .env                        Applitools key, server and proxy, when they are not set in the environment (git-ignored, 12)
  .env.example                the sample .env that init writes, with placeholders only (committed, B-51)
  fixtures/sample-upload.pdf  the single file used for every upload field
  journeys/
    common/                   shared flows: login.yaml, go-home.yaml
    generated/                explorer output, one file per journey, nested by area
      pay-and-transfer/
        paynow/
          mobile.yaml
          mobile-neg-amount-empty.yaml
          uen.yaml
      wealth/srs/contribute.yaml
      _retired/               journeys the last re-explore could no longer reach
      _unverified/            journeys whose first replay failed (7.11)
      _errors/                journeys that end on an error screen (7.15); run skips them
    manual/                   recorder and guide output; same nesting; never touched by tools
  guides/                     waypoint files written by people
  reports/
    <run-id>/                 one folder per run; the run id is the date and time it started
      index.html              run report with screenshots
      results.json            the same results for programs
      pictures/<journey>/     every snapshot of the run
      failures/  traces/      screenshot and trace of each failed journey
    coverage.md               screens, journeys, blank pages, stuck forms
    testid-worklist.md        elements that need a test id
    mocks-not-drafted.md      front-end tests `autoexplore mocks` could not turn into a mock (18.2)
  .autoexplore/               machine state: explore graph, run history (not for people)
  .gitignore                  keeps secrets.local.yaml, .env and .autoexplore/ out of git, and the reports'
                              pictures/, failures/ and traces/ (B-57); the rest of reports/ is committed
```

There is no folder of screen files. Targets are written on the steps of each journey (6.1).

## 6. Core concepts

### 6.1 Screens, elements and where targets live

A screen is one page or dialog. An element is one thing on it: a button, a field, a card.

**Every step carries its own target** (owner decision D-25). There is no shared file of
targets per screen. A step names the element for people and, on the next line, says how the
tool finds it:

```yaml
- click: Mobile
  target: testid=paynow-tab-mobile
- fill: Mobile no.
  target: name=mobileNumber
  with: +6581234567
- click: Next
  target:
    - form > button[last]
    - text=Next
- on screen: Review and confirm (PayNow)
  route: /reviewAndConfirm/paynow
```

Rules:

- The words after the command (`Mobile`, `Next`) are a **label for people**: the visible text
  at exploration time. The runner never uses the label to find anything, so it can be reworded
  freely. The text actually used for finding, when it comes to that, is the separate `text=`
  target.
- Labels written by the explorer are made unique on their screen from the nearest heading or
  row: `Push notification (Bill payments)`, `Edit (Contact details, Mobile no.)`,
  `More (row 1)`.
- `target:` is required on every step that touches or checks an element. It holds one target,
  or a short list tried in order (6.3).
- `on screen:` is a checkpoint. It carries the `route:` the page must be on, or a `target:`
  that must be visible (used for dialogs and for screens that share one route), or both.
- A journey file therefore holds everything the runner needs. Nothing else is read to replay
  it, apart from the shared flows it names under `use:`.
- The explorer still remembers every screen and element it has met, in its own crawl state
  under `.autoexplore/` (not for people). That memory drives the crawl, the coverage report
  and the test-id worklist. The runner never reads it.

The cost of this choice: one element's target is repeated in every journey that touches it,
so a renamed test id means changing many files. Three things soften that. Fallback targets
keep a run passing as "healed" while the files are being updated. A re-explore rewrites the
targets in generated journeys. The `retarget` command changes one target in all journeys at
once (owner decision D-43).

### 6.2 Element kinds and Material UI adapters

Each element has a kind. The kind picks the adapter that knows how to drive that component.
Recognition uses roles, input types and `Mui*` class names, never text. Emotion classes such
as `css-15v65ck` change between builds and are never used.

| Kind | Recognized by | Driven by |
|---|---|---|
| button | `button`, `[role=button]`, `.MuiButton-root` | click |
| icon button | `.MuiIconButton-root`, or a button holding only an icon | click |
| link | `a[href]`, `[role=link]` | click, same origin only |
| card | non-native element with a React `onClick`, `.MuiCardActionArea-root`, or pointer cursor | click |
| tab | `[role=tab]` | click; selected state from `aria-selected` |
| chip | `.MuiChip-clickable` | click |
| accordion | `.MuiAccordionSummary-root`, button with `aria-expanded` | click; state from `aria-expanded` |
| textbox | text-like `input`, `textarea` | clear, type, blur |
| password | `input[type=password]` | type |
| select | `.MuiSelect-select`, `[role=combobox]` with a listbox popup | open, wait for `[role=listbox]`, pick `[role=option]` by position or `data-value`. When a dialog opens instead and holds options, menu items or list buttons, that dialog is the list (B-56): type the `search:` words into its first text box, open the shut group (accordion) that holds the option, click it, wait for the dialog to close |
| autocomplete | `.MuiAutocomplete-root` | type or open, pick option by position |
| date | date picker field with a calendar button; or a field a person cannot type into (read-only or `inputmode=none`) with a clickable end adornment, when its name, a calendar icon or the date it holds says so (B-34) | open calendar (its button, its adornment, or the field itself), pick the day by its timestamp attribute or, when days carry none, by the date the app's React component for each day holds (B-35); move months with the arrows; fallback: type into the field |
| checkbox, switch | `input[type=checkbox]` | set to the wanted state |
| radio | `input[type=radio]`, `[role=radiogroup]` | pick by `value` or position |
| otp | a row of single-character inputs (`maxlength=1`), or 4 to 8 narrow numeric boxes together with no other text field among them (B-34), or `autocomplete=one-time-code` | type one digit per box |
| upload | `input[type=file]`, often hidden | attach the configured sample file |
| menu item | `[role=menuitem]` inside `[role=menu]` | click |
| dialog | `[role=dialog]`, `.MuiModal-root` | scope for the elements inside |

The select, date and autocomplete rows are **(confirm on real app)**: the bank uses its own
design-system layer on top of Material UI. Adapters are small and replaceable for that reason.

### 6.3 Targets and the locator ladder

For every element the selector engine produces several targets, best first. What is written
on the step depends on how strong the best one is:

- A test id, an `id` or a `name` (tiers 1 and 2) is written alone, on one line.
- Anything weaker is written as a short list: the best target, up to two text-free fallbacks,
  and the visible text as the final entry.

`write fallbacks: always` in the config makes the tool write the list on every step, for teams
that prefer more self-repair over shorter files.

| Tier | Target | Used when |
|---|---|---|
| 1 | `testid=...` | A non-empty, unique test id exists. Attribute names are configurable (`data-testid`, `data-test-id`, `data-qa`) |
| 2 | `id=...`, `name=...` | The value looks hand-written, not generated (`:r1:`, `mui-12345` are rejected) |
| 3 | `link=/path`, `name=x value=y`, `type=password` | Other stable, untranslated attributes |
| 4 | `react=Component key` | Optional. Component name and key read from React in dev builds |
| 5 | `anchor > kind[n]` | Structure: nearest ancestor with a tier 1 to 3 target, or a landmark (`main`, `form`, `dialog`, `table`, `row[n]`), then kind and position |
| 6 | `text=...` | Last resort. The element's own visible text, exact match, same kind, exactly one match on the screen |

At replay the runner tries the first target on the step. If it matches nothing, or more than
one element, it tries the next. A step that passes on a fallback is reported as **healed**,
with the target that worked and the file and line, so the step can be updated. This is
deterministic self-repair with no AI.

The first target is tried alone for one second before the fallbacks get a turn. Without that
head start a fallback such as `form > button[last]` could match a different element while the
page is still drawing the real one. After the second, all targets are tried in order, again
and again, until one matches or the step's time runs out.

How the text tier is used (owner decision D-04, detail in DECISIONS P-19):

- It is the main target only when tiers 1 to 5 cannot find the element uniquely and
  repeatably, for example an item whose position in a list is not stable.
- For an element whose best target is structural, it is the last entry of the step's
  `target:` list and is tried only after the text-free targets have failed. A pass this way
  is reported as **healed by text**.
- A step whose first, or only, target is `text=` is reported as **found by text** every time
  it runs. `lint` warns about it, and it is counted with the healed-by-text steps.
- An element with a test id, an `id` or a `name` gets no text target.
- A text target works only while the app shows the language it was recorded in. When it
  misses, the failure reason says the app may be in a different language.
- Only the element's own rendered text counts. Placeholder, `aria-label` and `title` are not
  used. Elements with no text, such as icon buttons, have no tier 6.
- Fingerprints and the `route:` check of `on screen` never use text.

If a target lands on a non-interactive node (for example a `span` with the id), the nearest
clickable ancestor is used.

Elements whose best target is tier 4, 5 or 6 go into `reports/testid-worklist.md` with the
screen, the element name, the kind and a suggested test id such as `paynow-next-button`.
Tier 6 elements are listed first, because they break when the language changes. A raw
`css=` target written by hand is listed second.
Empty test ids (`data-testid=""`) and duplicates are listed there too.

Built so far (Phase 2): the runner writes the worklist after every run, from the steps that
ran. Tier 4 (React) and the lists of empty and duplicate test ids come with the explorer;
`doctor` already counts empty and duplicate test ids on the home page.

### 6.4 Screen fingerprint

The fingerprint decides whether two moments in the browser are the same screen. It contains no
text, so it is identical in every language.

1. Take the settled DOM without the shell (header, top navigation, footer).
2. List every interactive element and landmark as `kind + stable key`, where the stable key is
   the test id, id, name or link path if present, otherwise the structural position.
3. Collapse repeated sibling structures (table rows, account cards) into one entry, so five
   payees and six payees are the same screen.
4. Fine fingerprint = hash of route pattern + open dialog + that list. The explorer uses it to
   know when an action revealed something new.
5. Coarse identity = route pattern + landmark structure. It is what gives a screen its name.
   Fine variants under one route (PayNow tabs) share that name unless they share under half
   of their elements, in which case they are named as separate screens.

Values typed into fields, checked radios and enabled or disabled buttons are not part of the
fingerprint, so filling a form does not create new screens.

### 6.5 Settle: waiting without sleeps

After every action, explorer and runner wait until all of these hold, up to a timeout:

- the URL has stopped changing;
- no network request has been pending for 300 ms;
- the DOM has had no mutation for 300 ms;
- no progress indicator is visible (`[role=progressbar]` that has no `aria-valuenow`, so a
  progress bar that shows an amount does not count; `.MuiSkeleton-root`; `[aria-busy=true]`).

The ripple that Material UI draws inside a clicked button fades for half a second. It is not
counted as a change of the page.

Micro-frontend bundles load lazily, so the first visit to an area can take longer. Four
things deal with that:

- `timeouts: step` is the normal limit for one step, and `timeouts: first visit to an area`
  is a longer limit used the first time a session enters each area.
- `busy indicators` in the config lists extra targets that mean "still loading", for a
  loading spinner of the app's own that the rules above do not recognise.
- Any step can carry its own `timeout:` line.
- The journey commands `wait for:`, `wait until gone:` and `wait:` cover the rare cases the
  automatic wait does not (see YAML_COMMANDS.md).

**The address changes before the page does.** Found on the sample bank on 7 Dec 2026 (B-04).
React Router 7 treats a navigation as a low-priority update, so when the next page is loaded
lazily the address bar changes at once while the old page stays on screen until the new one is
ready. If the app shows no loader, the page is completely quiet during that time: the address
has stopped changing, no request may be pending, and nothing in the DOM moves. The four
conditions above would then report "settled" on the old page. The real app uses the same
router and lazy loading, so it may behave the same way. Settle therefore has one more
condition:

- when the action changed the address, the content outside the shell must also have changed
  (its fingerprint differs from the one taken before the action, or its container was
  replaced) before the page counts as settled. The wait for that lasts up to the step limit,
  or the first-visit limit on the first visit to an area. If the content never changes, the
  step is reported as "address changed, page did not", which is a failure reason of its own
  and not a blank page.

The sample bank has all three cases so each can be tested: a loader with `role=progressbar`
(Pay & transfer), the app's own loader with no role (Wealth), and no loader at all (Accounts,
Services, Profile).

**A wait that runs out does not fail the step by itself.** The page may simply never go
quiet, for example because of a rotating banner. The step is given a remark, the journey gets
a warning, and the next step is tried. Only when a later step fails does the wait become part
of the failure reason (section 8). A wait that runs out is never followed by a reload (6.7).

How "the content changed" is decided, without reading any text: before the action the tool
marks the elements directly inside `main` and takes an outline of the page made of tag names,
roles and test ids only. The content has changed when a marked element has left the page, when
the outline differs, or when a dialog opened.

### 6.6 Blank page detection

A page is blank when, after settle and one extra wait, the area outside the shell has no visible
text and no visible element with size, or the app root is empty. The explorer then records the
route, the path that led there, and any console errors or failed requests, and adds it to the
"pages without mock data" list in the coverage report.

**It never presses browser back and never reloads on a white page**, because that logs the
session out (owner decision D-35). The action that led there is marked "leads to a white
page" so it is not tried again, and the explorer continues from a fresh login (6.7). The
runner's `snapshot` step refuses to capture a blank page and marks the step as skipped; the
journey ends there as "blank page" and the next journey starts with a fresh login.

### 6.7 Moving around: clicks only

After login, the explorer, the runner and the guide compiler move through the app only by
clicking elements, the way a person would.

- They never use the browser's back button, never reload, and never type an address
  (owner decisions D-35 and D-42). On the bank app each of the three logs the session out,
  anywhere after login, not only on a white page. `doctor` checks this on every app it is
  pointed at.
- `open:` is used only at the very start of a session, inside the login flow.
- To return to the home screen the tool runs the shared flow `common/go-home`, which clicks
  the home item of the top menu.
- When the home screen cannot be reached that way (white page, a dialog that will not close,
  a lost session), the tool closes the browser context and logs in again. This is called a
  **fresh login** in the rest of this document.
- `back and reload log out: no` in the config lifts the restriction for apps that do not
  behave this way.
- Some apps open the page that was open when the last session ended, not the home page,
  after login. When the login flow fails only at its last step, an `on screen` check, and the
  page is not the login page, the tool runs `common/go-home` and the login counts as passed
  (B-42). The first time costs the wait of that check; later logins of the same run check
  for 3 seconds at most. The step's report line says what happened.
- The browser reaches only the app's own host, this computer (localhost, 127.0.0.1, [::1],
  `*.localhost`) and the hosts in `allow sites`. Every other request is stopped inside the
  browser before it leaves the machine (`block other sites: yes`, the default), so an office
  proxy never asks for a password in the middle of an unattended run, and nothing of the
  app's traffic goes elsewhere. `doctor` reports only how many were stopped (B-42).

## 7. Explorer

### 7.1 Inputs and outputs

Inputs: config, seed, data rules, `journeys/common/login.yaml`, and the saved crawl state if
there is one.
Outputs: `journeys/generated/**`, coverage report, test-id worklist, stuck queue, and the crawl
state under `.autoexplore/`.

Exploring is done with the app in English (owner decision D-29). The language toggle sits
before login, so a later run in a second language would switch it in a variant of the login
flow.

### 7.2 The loop

```
log in with common/login
state = fingerprint(current page)
repeat until the frontier is empty or a budget is hit:
    pick the nearest state that still has an untried action
    get there: stay, follow known edges, or click home and replay the path
               (fresh login when home cannot be reached; never back, reload or a typed address)
    do the action (click, or fill the form and press its main button)
    settle
    blank?            -> record as unmocked, fresh login, continue
    left the origin?  -> record as external, fresh login, continue
    new state?        -> add to graph, discover its actions and their targets
    known state?      -> add the edge only
    dead end?         -> emit a journey for the path that led here
    save graph and frontier to disk
```

The graph is saved after every step, so a multi-hour crawl can be paused, resumed, or continued
after a crash.

### 7.3 Finding clickable things

A script injected into the page collects candidates from four sources:

1. Native controls and ARIA roles: links, buttons, inputs, tabs, menu items, options.
2. Material UI markers: `.MuiButtonBase-root`, `.MuiCardActionArea-root`, `.MuiChip-clickable`,
   `.MuiAccordionSummary-root`.
3. React click handlers. React stores each node's props on the DOM node under a key starting
   with `__reactProps$`. A node whose props contain `onClick` is clickable even if it is a plain
   `div`. This is how clickable cards are found.
4. Computed style `cursor: pointer`, as a backup.

Nested hits are reduced to one: the semantic control if there is one, otherwise the outermost
node with its own handler. Hidden, zero-size, covered and off-origin elements are dropped, and
so is everything on the do-not-click list (log out, external links, links that open a new tab).

**Links that open a new tab are skipped for now** (owner decision D-24). Any link with
`target="_blank"` is never clicked by the explorer, whether it points inside or outside the
app. It is still recorded: the coverage report lists each one with its screen and address
under "new-tab links skipped", so nothing disappears silently. The recorder does not follow
them either. Following new tabs can be added later without changing the journey format.

**Links with no address (B-61).** An `<a>` with no `href` is a link when the app's own code
answers its clicks: a React `onClick` on the `<a>` itself, or a pointer cursor of its own
(rules 3 and 4 above). A title whose click opens a PDF through the page's script is one. One
that only styles some text is not. Such a link leads to no other page, so `external links`,
`links that open a new tab` and `route:` lines never match it; a `do not click` line with its
label or target does. A `target="_blank"` on it means nothing without an address, so it is
clicked like any other. Its targets are a test id or id when it has one, otherwise its place
or its text.

**Tabs the app opens.** One browser context, one tab: every step acts on the first tab. When
the app opens another tab or window (a document, a help page), the session closes it the
moment it appears, without waiting for it to load, in `run`, `explore` and `doctor`. The step
that opened it gets the remark "It opened another tab, which the tool closed at once"; a tab
that no step accounts for is a warning for the journey. An explore action gets the note "It
opened another tab, which was closed." While a person records, the tab stays open behind the
app's tab, which comes back to the front, so they can look at it; nothing done in it is
recorded (B-61).

### 7.4 Kinds of action

| Group | Examples | How it is explored |
|---|---|---|
| Navigation | top menu, cards, links, Next, Confirm, Submit | Click, expect a new screen |
| In-page | tabs, chips, accordions, "show all", menus, edit icons | Click, expect new elements on the same route |
| Data entry | text, amount, select, date, OTP, upload | Not clicked one by one; handled by the form filler |

### 7.5 Forms

A form is a group of fields that share a main button (Next, Save, Submit, Log in).

1. **Detect fields** and their limits: `type`, `inputmode`, `maxlength`, `pattern`, `required`,
   `aria-required`, `min`, `max`.
2. **Choose a value** for each field from `data-rules.yaml`. A rule matches first on the test
   id, name or id (`amount-input` contains `amount`), then on the English label seen while
   exploring, then on the input type. Selects and radios take the first enabled option unless
   the seed says otherwise. Dates use a relative value such as `tomorrow`.
3. **Check validity** without understanding the form: the main button became enabled, no field
   has `aria-invalid=true` or `.Mui-error`, and clicking the button changes the state.
4. **If it does not pass**, look at which fields are flagged and step down the value ladder for
   those fields only: other lengths within `maxlength`, digits only, upper-case alphanumeric,
   lengths hinted by numbers in the helper text. A fixed number of attempts per field.
5. **If it still does not pass**, put the form in the stuck queue (7.10) and move on.

The values that worked are written into the journey as plain literals, so replay is repeatable.

### 7.6 Choices: dropdowns, radios, tabs

The question for every tab, dropdown and radio group is: is this a different journey, or just
another value for the same journey? The explorer answers it by comparing the shape of the
screen, with no AI.

- Each option is selected once and the fine fingerprint (which fields and buttons are present,
  and which fields are required, ignoring text and typed values) is compared. A field that
  only becomes required (Payee city, for one bank country) makes another shape.
- Same shape as before: the option is only a value. No extra journey is written.
- Different shape: the option is a real variant and gets its own branch, and so its own
  journeys.
- Options that give the same shape are grouped, and one journey is written per distinct
  shape. A list of 12 purposes where only "Other" adds a field gives 2 journeys, not 12.
- Checking whether an option leads to a different *next* screen needs a full run per option,
  so it is done only for elements listed under `try every option` in the seed.
- Dropdowns that hold data, such as payee, pay from, to account, are listed under
  `pick one at random` in the seed, or detected by having many options. One option is chosen
  with the seeded generator and its position is written into the journey.
- At most `max options to try` (default 10) are tried per dropdown, spread evenly.
- Tabs and radio groups follow the same rule: one branch per variant that changes the screen.
- Every such decision is listed in the coverage report, for example "PayNow tabs: 4 variants,
  4 journeys", "Purpose: 12 options, 2 shapes, 2 journeys", "From: data list, 1 picked". A
  person can overrule any of them in the seed (`try every option`, `pick one at random`).

### 7.7 Lists and repeated items

Rows, cards and chips with the same structure are treated as one. The explorer acts on the
first item only (`rows to explore per list`, default 1). Pagination and "show more" are opened
once to record the screen and not followed further.

### 7.8 Where a journey starts and ends, and its name

Every path in the exploration tree from the home screen to a dead end becomes one journey. A
dead end is a state where every remaining action is excluded or leads to a screen already
known, for example a result page whose only buttons are "Back to home" and "Make another
transfer". Screens in the middle of a path are covered as part of longer journeys.

Only forward paths become journeys. "Cancel" and "go back" paths, such as closing the OTP
dialog or pressing Go back on a review screen, are not written as journeys for now (owner
decision D-34).

When the path is written out:

- `use: common/login` is added at the top.
- Every step that touches an element gets its `target:` line (6.1, 6.3).
- `on screen:` with its `route:`, and `snapshot`, are inserted at every screen change.
- The file path is `generated/<area>/<flow>/<variant>.yaml` for a positive journey and
  `generated/<area>/<flow>/<variant>-neg-<field>-<reason>.yaml` for a negative one. Area and
  flow come from the page breadcrumb when there is one, otherwise from the first navigation
  click and the entry card. Variant comes from the branch choices (tab, option). Positive
  names carried `-happy` until 10 Dec 2026; the owner dropped it (B-50).

Each journey stores a path signature. On a re-explore the same signature updates the same file,
including its targets and labels, new paths create new files, and paths that vanished are moved to `generated/_retired/` and
listed in a "what changed" summary. Nothing in `manual/` is touched.

### 7.9 Negative journeys

After a form has been passed with valid values, the explorer makes variants of that journey:

| Variant | What it does | What it expects |
|---|---|---|
| required field empty | fills everything, clears one field | main button disabled, or field flagged after clicking |
| invalid amount | `0`, negative, letters, far above the limit | same |
| wrong format | too short, illegal characters, for fields with `maxlength` or `pattern` | same |

A negative journey is saved only when the app visibly rejects the input (button stays
disabled, `aria-invalid` appears, an alert appears, or the screen does not advance). If the
mock accepts the bad input, that is listed in the coverage report as a finding and no journey
is written. All checks are text-free: `expect disabled`, `expect error on`, `on screen`.

### 7.10 When a form cannot be passed: a person helps once

The crawl never stalls on a form it cannot pass. The owner asked for a person to be brought
in at that moment (owner decision D-39), so there are two modes, set by `when stuck` in the
seed or by a flag on `explore`:

| Mode | For | What happens |
|---|---|---|
| `ask` | Someone is at the laptop | The explorer stops at that form, keeps the browser window on it, and alerts the person in the control center and the terminal. The person fills the form once by hand and presses its main button. The values are saved as a rule and the crawl carries on from there. If nobody answers within `ask timeout` (default 5 minutes), the form is parked and the crawl moves on |
| `park` | Overnight and headless crawls | The form goes straight into the stuck queue and the crawl continues with everything else |

The stuck queue holds, for each parked form, the screen, a screenshot, the fields, and the
values that were tried. In the control center a person picks an item and presses Resolve. The
tool replays to that screen in a visible browser and the person fills the form by hand once.

In both modes the recorder saves the person's values as rules in `data-rules.yaml`, scoped to
that screen, so the same form never needs help again. With `--headless` the mode is always
`park`, because there is no window to fill the form in.

### 7.11 Verification pass

Before a journey counts as generated, the runner replays it once from a fresh login, without
reusing a session, which proves the journey works alone. A
journey that fails its own replay goes to the report as unverified with the reason, and is
saved under `generated/_unverified/`. The second visit also shows which regions change between
visits (reference numbers, timestamps, greetings); those are written as `ignore:` lines under
the journey's `snapshot` steps so visual checks can ignore them.

### 7.12 Budgets and limits

Configurable in the seed: maximum steps per journey, maximum states per route, maximum options
per dropdown, rows per list, total screens, total time, total journeys. Hitting a limit is
reported, not silent.

The owner estimates the real app at 300 to 400 screens (D-37). The default cap on total
screens is set above that, at 600, so the cap only catches a crawl that has gone wrong.

### 7.13 How the crawl is built (Phase 4)

Phase 4 builds the part of the explorer that moves between screens. It fills no form and
writes no journey; both come in Phase 5. What follows is how it works in detail. Choices
made here are listed in `docs/DECISIONS.md` as B-33.

**Files.**

| File | What it does |
|---|---|
| `explorer/actions/inpage.ts` | Page script, self-contained like the core's. Lists what can be clicked on the current screen, with its kind, label, targets, region and list group, and the shape of the screen |
| `explorer/actions/rules.ts` | The do-not-click rules of the seed, applied to what the page script found |
| `explorer/graph/model.ts` | Screens, states, actions and the crawl state, as plain data |
| `explorer/graph/fingerprint.ts` | State and screen identity from what the page script found (6.4) |
| `explorer/graph/store.ts` | Saves the crawl state after every action and reads it back (atomic write) |
| `explorer/graph/frontier.ts` | Picks the next action and the state to do it from |
| `explorer/graph/offers.ts` | What a screen offers to click, as plain data, read from a crawl state (18.6) |
| `explorer/look.ts` | What the page shows now, read by the page script |
| `explorer/crawl.ts` | The loop of 7.2: travel, click, look, record. Also the crawl under a mock (18.6) |
| `explorer/coverage.ts` | Writes `reports/coverage.md` and `reports/testid-worklist.md` from the crawl state |
| `core/config/seed.ts` | Reads and checks `explore.seed.yaml` |
| `cli/explore.ts` | The `explore` command |

**Screens, states and actions.**

- A *state* is one fine fingerprint (6.4): the route pattern, whether a dialog or menu is
  open, and the sorted list of `kind:key` of everything on it outside the shell. A list
  counts once (7.7). Values, enabled or disabled, checked or not, and all text are left out.
- A *screen* groups states. A page is one screen per route pattern, so the four tabs of
  PayNow are four states of one screen. A dialog or menu is one screen per route pattern
  and the shape of the dialog itself. In a dialog, what each text field allows (its type,
  keyboard, maximum and minimum length, one line or several) is part of that shape, still
  with no text: one edit dialog opened by several buttons (mobile number, email address,
  mailing address) is then one screen per field it edits (B-40). A white page is one screen
  per route pattern.
- An *action* is one thing that can be clicked, named by its key: the first text-free target
  the ladder finds for it (`testid=paynow-tab-uen`, `main > card[3]`), or its kind and place
  when it has none. Actions belong to the screen, not to the state: an action tried from one
  state of a screen is not tried again from another state of the same screen. So the tabs of
  PayNow are each clicked once, from whichever state shows them.
- Actions of the shell (header, top menu, footer) belong to one shared "shell" screen and are
  each tried once in the whole crawl. The top menu is assumed to lead to the same place
  from every screen, so the path to what it opens is recorded as one click from home.
- Each state keeps the path that first reached it: the clicks from the home screen, written
  as journey steps with their targets. The crawl picks the nearest work first, so this path
  is close to the shortest. A shorter way found later replaces it, unless the shorter way is
  the known one with clicks left out: then the app remembered those clicks from an earlier
  session (a tab it shows again), and a new session would not (B-42). A state off the home
  screen also takes a way that starts at the top menu over a shorter one that starts with a
  click inside the home page, and the states found from it move with it: home can keep a
  filter from the journey before, the top menu cannot (B-42).

**What the page script finds.** The four sources of 7.3, inside the open dialog or menu if
there is one, otherwise inside the content area and the shell. Then:

- The content area is `<main>` (or `[role="main"]`), and the page body when there is none.
  Some apps put a page's title and tabs above `<main>`, in the same page container, with only
  the chosen tab's content inside `<main>` (B-63). So the page script also reads the page's
  own part around `<main>`: the outermost ancestor of `<main>` that holds no header or footer
  of the site (`header`, `footer`, `[role="banner"]`, `[role="contentinfo"]`) outside
  `<main>`. A nav does not stop it, since a breadcrumb is one, and what is in a nav is read as
  the shell either way. What is found there belongs to the page, like what is in `<main>`, and
  comes after it, so the items in `<main>` keep their order and keys. When `<main>` sits right
  beside the site's header and footer, as in most apps, there is no such part and nothing
  changes. The screen's name, the error words and the form region still come from `<main>`
  alone.
- Fields and their parts are not clicked: text boxes, passwords, one-time password boxes,
  dropdowns, autocompletes, dates, checkboxes, switches, radios, uploads, and any button
  inside a field (a calendar button, a show-password eye, a button that opens the file
  window). A state that has them is marked as a form that needs input, with the count of
  fields of each kind.
- A disabled button is not clicked. It is listed with the form it belongs to. An enabled
  button is clicked as the screen stands, Save and Delete in a dialog included (B-33).
- Hidden, zero-size and covered elements are left out.
- Lists (7.7): elements in table rows or list items of the same shape whose links lead to
  the same kind of page, and elements whose own test ids are the same once digits are
  replaced, are one list. The first `rows per list` items (1 unless the seed says more) are
  acted on, and the size of the list is recorded. Cards of the same shape that differ only
  in their text are *not* merged: each is clicked, because a page of service cards looks
  exactly like a list but leads to different screens. Menu items, tabs, and anything in a
  navigation bar, menu, tab bar or list box are never a list.
- The key of an action is its first text-free target; when that is only a place, the label
  is added, and an item of a list is keyed by the list. Top menu items are keyed by kind,
  where they lead and label. The state fingerprint uses the keys without any label (B-33),
  and which tab is chosen (`aria-selected` or `Mui-selected`): two tabs can show cards of the
  same shape, and without it the second tab looked like "no change" and its buttons were
  tried from the first tab (B-63).

**Do-not-click.** From the seed: a label (compared without regard to case and spacing), a
`route:` (a link to that address, and any click that lands there counts as ending the
session), or a `target:`. Links that open a new tab and links to another site are never
clicked, whatever the seed says. Each skipped element is recorded once per screen with the
reason.

**The loop.**

1. Fresh login (`common/login`). The page after it is the home state. Until the crawl knows
   a top menu, it looks again every half second until the menu shows (the header's items
   named in `entry points`, or the area) and stays the same for one more look, for up to the
   first-visit time, once per run: an app can draw its header after the rest of the page
   (B-43).
2. Pick the next action: an untried action that the current state shows, main content first
   and shell last; on the screen, its form first, then its main button, then the rest in
   page order, so a review screen is confirmed before Go back is tried (B-42). Otherwise the
   untried action whose nearest state has the shortest path.
3. Travel there when needed: press Escape if a dialog or menu is open, run `common/go-home`,
   then replay the state's path one step at a time. This is also how the crawl goes on after
   a form was parked, when it does not know what the page shows. When going home fails, a
   fresh login replaces it. A step that cannot be done is tried again after a **side step**:
   when the page shows another state of the screen the path expects there (another tab
   chosen, because the app remembers the last tab), a click the crawl already made on that
   screen, which led to the expected state, is made again, and from then on it is part of
   that state's way and of the ways found from it, so their journeys no longer rely on what
   the app remembered (B-42). On arrival the state is
   compared again, after a second look for up to 2 seconds when it is not the expected one
   (a dialog that opens once the app has answered); if the page shows another state of the
   same screen that still has the action, the crawl acts from there; if not, the action is marked as "could not be reached
   again" and the crawl moves on.
4. Mark the action as being done and save, click it with the runner's own click (so the
   step is the one a journey would replay), and wait for the page to settle. When a main
   button changed nothing, the crawl looks again for up to 2 seconds: a dialog can open only
   once the app has answered (the one-time password after Confirm).
5. Look at the result:
   - the login page or a do-not-click route: "ended the session", fresh login next;
   - another site: "left the app", fresh login next;
   - a blank page (6.6): recorded with its route, the clicks that led there and any app
     errors; "leads to a white page"; fresh login next;
   - an error screen (7.15): recorded once; the state is a dead end whose buttons are not
     tried; after a crash, fresh login next;
   - otherwise: the state is found or added, the edge is recorded, and its actions are
     added to its screen.
6. Save the crawl state and write one line to the action log. Go to 2.

The crawl ends when no untried action is left, or stops early at a limit: `steps per
journey` (a state further from home is recorded but not explored), `total screens`, the
`--budget` time, or Ctrl+C. Every stop is reported with its reason. Nothing after login
uses a typed address, back or reload, so the unit test that guards this (6.7) covers the
explorer too.

**One area (`--area`).** Only the area's top menu item is tried from home; the other menu
items and the home page's own content are "outside area". When the area's menu item leads to
the home screen (an app that opens on its Accounts page), the home page is the area's start
page: the crawl sets `areaAtHome`, the page actions left out are tried after all, those of a
dialog over home included, and the home screen and the screens found from it take the area's
name instead of Home, for the coverage report, the journey folders and the Applitools
application name (B-64).

**Saved state.** `.autoexplore/explore/crawl.json` holds screens, states, actions and the
lists below; it is written to a temporary file and renamed, so a crash never leaves half a
file. `.autoexplore/explore/actions.log` gets one line per action tried, written after the state
is saved; the state keeps the last line too, and a resumed crawl puts it back if a stop came
between the two (B-48). Pictures of clicks that failed go to `.autoexplore/explore/runner/`. With `--resume`
the crawl continues from the saved state; an action that was being done when the crawl
stopped is done again, anything finished is not. `--fresh` moves the old state to
`.autoexplore/explore-previous/` and starts over.

**What it writes.** `reports/coverage.md`: the totals and the reason the crawl ended;
screens by area (the first menu item on the path, or Home), each with its route, kind,
the clicks that reach it and whether it holds a form; error screens (7.15), white pages
included, with route, path and the error text; forms reached that need input (Phase 5 fills them); new-tab and external links
skipped; elements not clicked and why; actions that failed or ended the session; limits
hit. `reports/testid-worklist.md`: every element the crawl met with no test id, by screen,
with a suggested id, those found only by visible text first. Both files show the app's
text and are for the person at the machine, like the run report.

### 7.14 How form filling and journeys are built (Phase 5)

Phase 5 builds on the crawl of 7.13 in three steps, each with its own exit checks
(`docs/PLAN.md`): **5.1** fills and passes forms, **5.2** writes journeys, **5.3** brings a
person in when a form cannot be passed. Choices made here are listed in `docs/DECISIONS.md`
as B-36.

**Files.**

| File | What it does |
|---|---|
| `core/config/data-rules.ts` | Reads and checks `data-rules.yaml` strictly, like the seed |
| `explorer/forms/inpage.ts` | Page script, self-contained: the fields of the form on screen with their limits, hints, value and whether the app flags them; the main button; alerts |
| `explorer/forms/values.ts` | The value for a field (rules, built-in rules, a value by kind) and the ladder of other values. Plain logic |
| `explorer/forms/shapes.ts` | Groups the options of a dropdown or radio group by the fields each one shows (7.6). Plain logic |
| `explorer/forms/fill.ts` | Fills one form through the runner's own steps, checks it, steps down the ladder and presses the main button |
| `explorer/forms/stuck.ts` | The stuck queue, ask mode, and a person's answer saved as rules |
| `explorer/journeys/plan.ts` | The journeys the crawl state holds: paths, steps, names, signatures. Plain logic |
| `explorer/journeys/write.ts` | Writes, updates and retires journey files; keeps the signature index |
| `explorer/journeys/verify.ts` | Replays each new or changed journey once from a fresh login and finds the regions that change |

**What a form is.** A state holds a form when its region (the open dialog, otherwise the
page content outside the shell) has at least one field and a main button. The main button is
the last button of the region that Material UI draws as `contained` or that has
`type=submit`; the bank's buttons are drawn that way too (`docs/SITE_NOTES.md` 6a). A dialog
with no field, such as "Delete payee?", is not a form: its buttons stay plain clicks. Fields
with no main button, such as a search box above a table, are left alone. The main button of
a form is no longer a plain action; the form action presses it. The other buttons of the
region (Go back, Cancel) stay plain actions.

**A box to read first (B-55).** A region whose main button is off, with no field, and with a
box of text not scrolled to its end (terms and conditions with Accept below) is a form with
no fields. Filling any form starts by scrolling such boxes to their end with
`scroll to the bottom`, when the region has one; the step stays in the journey only when it
turned on the main button or a field (an "I have read the terms" checkbox), and is dropped
otherwise. Only boxes count here, not the page itself, so long pages are not scrolled.

**Documents to open first (B-61).** A region whose main button is off, with no field, and with
links that lead to no other page (no address, an empty one, or `#...`, not `target="_blank"`)
is a form with no fields too: Read these before you continue, with Unread or Read beside each
document and Continue below. Filling it clicks each such link once, in page order, after any
box was scrolled; the tab a link opens is closed by the session. The clicks stay in the
journey only when they turned the main button (or a field) on; otherwise the form is stuck
with "The main button stayed disabled". A link on the `do not click` list is not clicked. A
click that opened a dialog or left the page ends the round. These links are not plain actions
of the screen: clicked one by one, they would leave the main button on for the form action,
and its journey would miss them. Forms with fields are not changed by this.

**Form actions.** Like any action, a form action belongs to its screen. Its key is the main
button's key and the sorted keys of the form's fields. So the four tabs of PayNow, each with
other fields, give four form actions, and a form that only gained a success message keeps
the one it had. A variant (below) is another form action: the same key with the option it
picks.

**Errors.** No error in one action ends a crawl; only a failed login or a closed browser
does (B-45). An error while a form is filled closes any dropdown list or menu left open and
fills the form once more; a second error makes it a form the tool cannot pass (a person is
asked in ask mode, otherwise it is parked). An error in a click marks that action failed.
Either way the crawl goes on from home. Before a dropdown is opened to count its options, a
list left open by another field is closed (Escape, then a click on its backdrop), because
its invisible backdrop takes every click. A dropdown that opens a dialog to pick from has the
dialog's options counted in page order, those in shut groups too, as `option:` counts them;
the dialog is then closed with Escape, or its close button (B-56).

**Filling, in order.** A form is filled only where its state's own way leads (the path the
state was first reached by), because its journey is written along that way. Dialogs that look
alike are one state, yet can hold different fields: the edit dialog of the mobile number and
that of the email address. When the crawl is at the state but came another way, it goes
there again by the state's own way first (B-39). A form passed on the same page since counts
as another way: a saved setting changes what the page holds, so a journey replayed from a
fresh login would see something else (B-42).

1. Read the fields in page order: kind, label, targets, value, flagged or not, required,
   enabled, read-only, limits (`type`, `inputmode`, `maxlength`, `minlength`, `pattern`,
   `min`, `max`), the radio group it belongs to, and its hints (helper text, error text,
   placeholder, the text beside the value such as `SGD`). Hints are page text: they are used
   in memory and never saved.
2. For each field not handled yet, decide whether to touch it and with what (table below).
3. Do it as a runner step (`fill`, `select`, `pick date`, `check`, `upload`), so it is
   exactly the step a journey replays. Wait for the page to settle and read the fields
   again: a field can appear (Purpose "Other" adds "Please specify") or go away.
4. Repeat until every field was handled, at most three rounds of new fields.
5. If the main button is still disabled and no field is flagged: tick unticked checkboxes
   one at a time; then, for a form that saves only a change, pick another option of the
   first dropdown or radio group, or type into the first text field with no rule. A button
   still disabled before the press waits for a value the tool guessed wrong: the text boxes
   whose value the tool chose by itself go down the ladder, at most three rounds, before the
   form is parked (B-42).
6. Flagged fields go down the ladder (below).
7. Press the main button. **Passed**: the page shows another state, or the same state with a
   new success alert, and no field is flagged. When nothing at all changed, the crawl looks
   again for up to 2 seconds before it judges. Otherwise the flagged fields go down the
   ladder and the button is pressed again, at most three times. When the app shows a new
   error message but flags no field, the text boxes whose value the tool chose by itself
   (built in, by kind, or from the ladder; not from a rule or a person) go down the ladder
   instead. After three presses the form is **stuck** (5.3).

| Kind | Touched when | Value |
|---|---|---|
| text, number, email, phone | empty, flagged, or a rule names it | the rule, else by type |
| password | always | the rule, else built in: a label with current, existing or old takes `${login.password}`; with new, confirm or re-enter, the built-in new password |
| one-time password | always | the seed's `otp` |
| dropdown, radio group | nothing chosen, or flagged | the first enabled option, after the shapes are probed; a data list: a seeded random option. Group headings and disabled options are never picked |
| autocomplete | empty | option 1, or a seeded random option for a data list |
| date | always | the rule, else `tomorrow` (ladder: `today`, `in 7 days`) |
| checkbox, switch | required and unticked; otherwise only in step 5 | ticked |
| upload | no file chosen | the seed's `upload file` |

**Data rules.** `data-rules.yaml` (section 15). The first rule that matches wins: rules
for one field of one screen first, then `field looks like` rules in file order, then the
built-in rules, then a value by kind. `field looks like` matches a word in the field's test
id, name, id or English label (D-29). `use:` is written as the step's own line: `with:` for
a text field, `option:` for a dropdown or radio group (`2`, `last`, `value=OTH`, `random`),
`date:` for a date (`tomorrow`), `yes` or `no` for a checkbox, a file for an upload. A
`${...}` value stays as written, so a secret never lands in a journey. The built-in rules are
few and generic: an amount `25.00`, an email `test.user@example.com`, the passwords above
(`Newpass2026` for a new one), a card number made up to pass the Luhn check
(`4000000000000002`, cut to the field's length), a number `100`, a text `Test`. They come
after the workspace's own rules. An amount is known by "amount" in its words, or, when its
words name no count (income, quantity), by a currency in its label or hints (`(SGD)`, `S$`
beside the value), a placeholder like `0.00`, or a decimal keyboard (B-42).

**The ladder.** For a flagged field: a fixed list of other values, tried one at a time until
the flag goes. First an example the app gives itself (the words after "for example", "e.g."
or "such as" in its helper or error text, or a placeholder that looks like a value); then
values of the lengths that its limits and hints name (digits, upper-case letters with
digits, letters with digits); for a number, 1, 100 and on up to 1,000,000; for a dropdown or
radio group, the next options that can be picked; for a date, `today` and `in 7 days`. At
most 8 values per field. A value that came from a rule for that screen, or from a person, is never replaced.

**Dropdowns, radio groups and variants (7.6).** The first time a form is filled, every
dropdown and radio group that is not a data list is probed: each option (at most `options
to try`, spread evenly over the options that can be picked) is picked and the fields are read
again. Positions still count every option, headings included, because a journey's `option:`
does; a group heading or a disabled option is never picked (B-42). Options that show the same
fields make one group. The first group is the main one, and every other group adds a variant
form action that picks the group's first option. A field under `try every option` gets a
variant for every option up to the limit, whatever the fields. A field under `pick one at
random`, and every autocomplete, is a data list: one option is chosen with the seeded
generator among the options that can be picked (the seed's `random seed` and the field's
key, so every crawl picks the same one) and it is not probed. Each decision is kept on the screen and listed in the coverage report
("Purpose: 6 options, 2 shapes, 2 variants").

**Journeys (5.2).** When a crawl finishes or stops at a limit or its budget (not when it is
paused), the journeys are planned from the crawl state.

- Each state keeps the steps from home that first reached it: clicks, and the steps of form
  actions. The states form a tree.
- A journey ends at a **leaf**: a state that first reached no other state, whose actions are
  all done, that holds no form left unpassed, and that is not home. A journey also ends
  with each **commit** that led back to a state already known: a form action, or a click on
  the main button of a dialog (Edit payee, Save, back to Pay & transfer). Cancel and Go back
  are not main buttons, so their paths are not journeys (D-34). A journey whose last move
  is a commit counts as ending with a commit, also when that move led to a leaf (`ends` in
  the index and the outcome).
- A commit that led back to a state on its own way (a list, a hub) ends the journey there. A
  commit that led to a known state off its own way goes on down the tree to the end of that
  flow: a PayNow tab or a Purpose option reaches the same review screen as the first one,
  and its journey goes on through Confirm and the one-time password to the result. Down the
  tree, the child reached by a form or a main button is taken first (B-37).
- The steps: `use: common/login`, then each step of the path with its targets. After a
  step that led to another screen: `on screen:` with its route (parts the crawl replaced,
  such as `{digits(6)}`, become `*`), or with `target: dialog`, and `snapshot`. A menu gets
  neither. A success alert that appeared after a commit becomes `expect visible` on the
  alert's target. A journey always ends with a `snapshot`.
- The name: `generated/<area>/<flow>/<variant>.yaml` (B-50, B-58). Area: the screen's area.
  Flow: the last breadcrumb item of the first form's screen; a journey with no form takes
  the first screen it opens past the area's start page (the page a top-menu item leads to),
  not by a tab. Variant: the tabs and variant options chosen on the way, and for a journey
  with no form the screens it opens after its flow's screen; else `main`. A part named like
  the area or the flow is left out. Lower case, words joined with `-`, other characters
  dropped. The title is made from the same words. When a new journey's name is taken, the
  journey that has it is compared with it: the first move label or screen where their ways
  split is added, as `-via-<words>` and `, via <words>` in the title. Only journeys whose
  ways are the same get `-2`, `-3`, in signature order. A known journey keeps its file and
  its title; one whose file a person deleted is named afresh. Files written before B-50 end
  in `-happy`: the next writing renames them in place and updates the index, except where a
  person's copy in `manual/` has the old name, or the new name is taken.
- The signature is a hash of the text-free path (screen ids and action keys).
  `.autoexplore/journeys.json`, beside the crawl folder so that a new crawl keeps it, maps
  each signature to its file. On a later crawl the same signature keeps the same file, a new
  one makes a new file, and the file of a signature that is gone moves to
  `generated/_retired/`. Files are retired only after a finished crawl of the whole app,
  never after `--area` or a stop at a limit. A file is written only when its text changed.
- `manual/` is never written. When a file with the journey's own path is under `manual/`
  (a person took the journey over), the journey is not written to `generated/` at all.
  `autoexplore run` skips `_retired/`, `_unverified/` and `_errors/`.
- A journey that ends on an error screen, or goes through a state given up because it turned
  into one (7.15), is written to `generated/_errors/` under its usual name and is not
  replayed first. When a later crawl plans it without the error, it goes back to
  `generated/` and the `_errors/` copy is removed.
- A generated file renamed by hand is not recognised (owner's choice, B-50): the next writing
  puts the journey back under the name in the index. To change a journey, copy it to the same
  place under `manual/`, with the same name.
- **Ways back and the end of a flow (B-52).** A move that is not a commit and leads to a
  screen the journey already showed earlier (Go back, Cancel, a link to the page before) is a
  way back. When the journey comes back later to the screen it left that way, the part in
  between is cut out and the journey goes on from its first visit of that screen, if the next
  move is shown there; otherwise the journey is not written (D-34). A journey that went
  through a form and would end on a state whose screen goes on elsewhere (a form action or a
  main button shown here, done from another state of the same screen, that led to another
  screen) takes that move and goes on down the tree to the end, so a review screen always
  leads on to Confirm, the password and the result. Ways back are never taken this way.
- **Filled forms (B-52).** A form hop with at least one value is written as its value steps,
  then `snapshot: <screen name> (filled)`, then the click of its main button. Its checkpoint
  is marked `filled`: the replay does not compare it with the crawl's first visit (the empty
  form), and gives it the date and time lines and the ignore lines of the snapshot of the same
  state on arrival. Ignore lines kept from an earlier file are matched among plain and among
  filled snapshots separately.
- **Verification (7.11).** With `verify new journeys: yes`, a journey whose text differs from
  its file on disk is replayed once from a fresh login, through the runner's own steps, in
  the crawl's browser before it closes. Passed: it is written to `generated/`. Failed: to
  `generated/_unverified/`, with the reason in the coverage report; it is not replayed
  again until its text changes. A journey whose text did not change is not replayed again.
- **Regions that change.** On the first visit of each state the crawl notes the small
  elements of the screen (80 characters or less) that a test id or an id finds alone: a
  hash of each one's text, never the text (`explorer/journeys/inpage.ts`, kept in the state
  as `texts`). The replay notes them again at each snapshot. Those that differ get an
  `ignore:` line under that `snapshot` (a reference number, a time to the second). An
  element whose text looks like a date or a time is always ignored (B-12), because a crawl
  and its replay on the same day cannot tell it changes. An ignore line found once is kept
  on later crawls, so files settle instead of flapping.
- `--max-journeys <n>` stops the crawl once n journeys can be planned.

**Help from a person (5.3).** The two modes of 7.10.

- **park**: the form action is marked stuck and the form goes into the stuck queue. The
  queue is kept in `crawl.json` (`stuck`) and listed in `reports/stuck.md`: the screen, the
  clicks that reach it, the fields (labels and kinds), the values tried (masked) and a
  picture in `.autoexplore/explore/stuck/`. A form parked again replaces its old entry.
- **ask** (only with a visible window): the terminal rings and names the screen and the
  reason. The crawl logs in afresh, which gives a new browser context with the recorder's
  listener in it, travels back to the form by clicking, and fills it with the tool's
  values. The person corrects what is wrong and presses the main button (a click on it, or
  Enter). The form counts as passed once, after that press, the page shows another state
  or a new success alert, and no menu is open. Then the person's steps replace the tool's
  for the fields they touched, the form action is done, and each value the person typed or
  picked is saved as a rule for that field of that screen in `data-rules.yaml`
  (`saveScreenRules`: a rule with the same screen and field is replaced, others are added,
  comments are kept). A value that equals a secret is saved as its `${...}`. A typed
  password that is in no secrets file is not saved; the terminal says how to add it. If the
  form cannot be reached again, or nobody passes it within `ask timeout`, it is parked, and
  the terminal says which of the two happened.
- After a form is parked, the crawl goes home by clicking (Escape, then `common/go-home`)
  and logs in afresh only when that fails (B-42).
- `autoexplore explore --resolve` goes through the unresolved entries of the stuck queue in a
  visible window, in order: it logs in, travels to each one and asks as above, then moves to
  the next by itself. It ends by itself after the last one. It takes no other crawl option,
  refuses `--headless`, needs a saved crawl, and writes no journeys. An entry a person
  passed is marked resolved; one nobody passed within `ask timeout` stays in the queue;
  Ctrl+C stops early and keeps the answers so far. The next crawl passes a resolved form by
  its rule and writes its journeys.
- The person in the exit checks is a script (`AUTOEXPLORE_ASK_DRIVER`, test use only) that
  types into the page in place of a person.

**Saved state.** `crawl.json` becomes version 2: path steps carry their command and their
lines (`with`, `option`, `date`); an action can be a form action with its steps, variant (or,
for the main one, the option it chose) and alert, and marks a main button; a screen keeps the
choices made for its form and its breadcrumb; a state keeps the hashes of its small texts;
the stuck queue and the outcome of the last journey writing are added. A version 1 state is
read with every step as a click.

### 7.15 Error screens (B-49)

Some screens show an error instead of their content: a dialog that says "Something went
wrong", a page that says "Unable to retrieve your GIRO arrangements", the development
overlay after the app threw, or a white page. Most of them come from the mock server, which
does not have data for every page. The crawl records each one once, lists it in the coverage
report, and does not go into it.

**What counts.**

| Kind | How it is told | Words in the report |
|---|---|---|
| Error dialog | An open dialog (`role="dialog"` or `alertdialog`) whose text holds an error word | error dialog |
| Error message on the page | No dialog is open, and the page's own text holds an error word | error message on the page |
| App crash | The development overlay of webpack (`iframe#webpack-dev-server-client-overlay`) or Vite (`vite-error-overlay`) is shown. Its heading ("Uncaught runtime errors", "Compiled with problems") is the matched word, its first message the text | app crash |
| White page | 6.6, as before | white page |

The error words come from `error words` in `explore.seed.yaml` (15). Left out, the defaults
are: Something went wrong, Try again later, Unable to, An error occurred, An error has
occurred, Service unavailable, Temporarily unavailable, Page not found. A list that is written
replaces the defaults. Case does not matter; in languages written with spaces a word matches
whole words only; a trailing "…" or "..." is ignored. The words are matched in the language the
app shows. Text never looked at: messages under a field (form validation), labels, fields,
buttons and links, and the header, menu and footer. A crash is checked first, then the open
dialog, then the page.

**How it is built.**

- The page script (`explorer/actions/inpage.ts`) returns `error` with the page look: its
  kind, the word that matched and the line of text that holds it (200 characters at most).
  The crawl masks the line like any value before it keeps it.
- Identity: an error state's id carries its kind (`error:<kind>` is added to what is hashed),
  so it is never the same state as the working page; states without an error keep the ids
  they had. An error dialog's screen id ends in `:error`, so it never shares a screen with a
  working dialog of the same shape.
- `State.error` holds the kind, word and text. `crawl.errorScreens` lists each error screen
  once, by route, kind and word, with the clicks that led there.
- Dead end: the buttons of an error state get the status `error screen` and are never tried.
  The frontier never acts from an error state and never picks one as the state to travel to.
- Given up: a state the crawl knows as working turns into an error screen by itself when a
  click on it fails and the page then shows an error screen on the same route, or when a trip
  to it ends on an error screen, after replaying its way or part way along it. The state gets
  `brokenBy` (the error state) and every untried action that only given-up or error states
  show gets `error screen`. The state at home (reached by no click) is never given up and
  never a dead end.
- After a crash the crawl logs in afresh: the overlay covers the page and its menu.
- Forms (7.14): after the main button, a field marked invalid means validation and the value
  ladder goes on. An error dialog, a crash, or an error word on the page with no field marked
  invalid is an error screen: the form action is done and leads there.
- Journeys (7.14): a journey whose states include an error state or a given-up state is
  written to `generated/_errors/`, without the replay. `run` skips `_errors/`.
- Report: the "Error screens" section of `reports/coverage.md` lists every error screen and
  every white page: what it is, the address, the clicks that led there, the error text and
  the word that matched. The totals and the numbers line count them.

**Checks.** `e2e/habits/error-screens.ts` (port 3292) and unit tests in `test/explorer.test.ts`
and `test/journeys.test.ts`, each named B-49.

## 8. Runner

1. Collect the journeys asked for: one file, a folder, a tag, everything, or the failures of the
   last run. A file in `manual/` replaces the file with the same relative path in `generated/`.
   A journey with a `run with:` line is planned once per name in it: all plays with the default
   data first, then the plays with a mock (18.4).
2. Journeys run in order, one at a time. One login is reused across the run (owner decision
   D-36):
   - `use: common/login` means "make sure the session is logged in". When there is no live
     session, the runner opens a fresh browser context and runs the login flow. That is the
     case for the first journey of a run, for one journey run alone, and after any failed
     journey, blank page or lost session.
   - When the session is alive, the runner returns to the home screen with `common/go-home`
     (a click, never a typed address) and starts the steps. If home cannot be reached, it
     falls back to a fresh login.
   - `--fresh-login`, or `reuse login across journeys: no` in the config, gives every journey
     its own fresh login.
3. For each step: find the element through the step's `target:` line, trying each target in
   order; work out its kind from the page (6.2) and pick the adapter; act; settle. A tab the
   app opens is closed at once and the steps go on in the first tab; the step gets a remark
   that says so (B-61, 7.3).
4. On failure: stop the journey, take a screenshot, save a Playwright trace, and classify the
   reason with fixed rules.

| Failure reason | Detected by |
|---|---|
| Journey file error | The journey, or a shared flow it uses, has a mistake that `lint` reports. No browser step is run for it |
| Mock not used | Every step passed, but the call the play's mock answers was never made (18.4) |
| Shared flow failed | A `use:` flow failed. The journey is **blocked**, not failed, and the report shows what went wrong inside the flow. After three in a row the run stops, so a broken login does not fail 2,000 journeys one by one. The journeys that were not reached are **skipped** |
| Blank page | Blank detection fired (6.6). Errors the app reported are quoted under it |
| App error | An uncaught error in the page, or a 5xx reply, during the failing step or the step before it |
| Address changed, page did not | The address changed but the content never did (6.5) |
| Unexpected validation error | The app marks a field as invalid, the journey has no `expect error on` step, and the step failed because something was missing, disabled, on the wrong screen or did not hold. The report names the field |
| Timeout | The wait before the failing step ran out (6.5), or the step itself did not finish in time |
| Element not found | No target on the step matched. The report says why for each target and lists the closest test ids on the page. If the last target was `text=`, it adds that the app may be showing a different language |
| Wrong screen | `on screen` did not match its `route:` or `target:`; the report shows the address actually reached |
| Element disabled | Found but not enabled within the timeout |
| Check failed | An `expect ...` step did not hold |
| Step could not be done | The element was found but the action failed, for example an option that is not in the list or a day the calendar shows as disabled |
| Visual difference | Applitools reported a difference. Not a failure: the journey still counts as passed and is listed in a separate "visual difference" section (owner decision D-32) |

The rules are tried in the order of the table, top to bottom, and the first one that fits
gives the reason. The same facts always give the same reason. The step's own message is kept
under the reason, so nothing is hidden: "Unexpected validation error" still shows that the
next screen was not reached.

5. Results are written to disk after every journey, which is what makes pause and resume work.
6. Exit code 0 when everything passed, 1 when a journey failed, was blocked or was not run,
   2 for setup errors, 130 when the run was paused or stopped before its end.

What is saved on a failure:

- A screenshot of the page at the moment of the failure.
- A Playwright trace, in `reports/<run-id>/traces/`. `save a trace on failure: no` in the
  config switches it off. The recording starts after the login flow, so the login values are
  never in a trace, and it is not started at all for a journey that types a secret
  (section 17).

Names the runner relies on: the login flow is `journeys/common/login.yaml` and the way home
is `journeys/common/go-home.yaml`. A journey that must start logged out writes `use: []`.

### 8.1 Pause and resume

A full run of 2,000 journeys takes many hours, so a run can be paused and continued from the
same place.

| Action | How | What happens |
|---|---|---|
| Pause | Pause button in the control center, or Ctrl+C once in the terminal | The journey in progress finishes, then the run stops. Nothing is lost. The command answers exit code 130 |
| Stop now | Stop button, or Ctrl+C twice | The browser is closed and the run ends at once. The journey that was cut off has no result |
| Resume | Resume button, or `autoexplore run --resume` | Continues with the first journey that has no result. Finished journeys are not run again |

- A journey that was cut off starts again from its own first step, after a fresh login. That
  is safe because every journey can run alone (hard rule 5).
- The same mechanism covers a crash, a closed laptop lid, a restart, or the localhost app
  going down: run `--resume` when ready.
- The list of journeys is fixed when the run starts and saved with it, so resuming runs
  exactly the journeys that were planned, in the same order, even if files changed meanwhile.
- A resumed run keeps its run id: one report for the whole run, and one Applitools batch.
- The run id is the local date and time the run started, such as `2026-12-07-0930`. A second
  run in the same minute gets `-2` at the end.
- The state is one file, `.autoexplore/runs/<run-id>/run.json`, rewritten in one move after
  every journey so a crash can never leave half a file.
- The explorer pauses and resumes the same way (`autoexplore explore --resume`), continuing
  from its saved graph.

## 9. Recorder

`autoexplore record --name pay-and-transfer/paynow/mobile-happy` opens a visible browser, logs
in with `common/login`, and writes down what the person does as a journey. It uses the same
selector engine as the explorer. Built in Phase 3.

### 9.1 How it works

```
the person clicks and types in the browser
        |
page listener   (recorder/inpage.ts)    works out what was done, and to which element
        |       one small message per action, sent to Node
step builder    (recorder/steps.ts)     merges messages into steps, adds `on screen` and `snapshot`
        |
journey writer  (core/yaml/write.ts)    writes the YAML text, which is read back through `lint`
```

- The page listener hears `pointerdown`, `click`, `input`, `change` and `keydown` on the whole
  window, before the app's own code sees them. It never stops or changes an event.
- For each action it asks the core's page script for the element's kind, label and targets
  (9.3) and sends one message to Node.
- The step builder is plain logic with no browser in it, so unit tests cover it.
- Only the top page is listened to. Content inside an `iframe` is not recorded.
- Only the window the recording started in is recorded. When a link opens another tab, the
  click is written and what happens in the other tab is not (new tabs are not followed yet).
  The other tab stays open for the person, and the app's tab comes back to the front (B-61).

### 9.2 What becomes which step

| The person | Step written |
|---|---|
| Clicks a button, icon button, link, card, tab, chip, accordion, menu item, or a table row that reacts to clicks | `click` |
| Types in a text box, password box, autocomplete or typed date field | One `fill` with the final text, however many keys were pressed |
| Types a one-time password into its boxes | One `fill` on the first box, with all the digits |
| Opens a dropdown and picks an option | One `select`. `option: value=...` when the option carries an untranslated value that is unique in its list, otherwise its position |
| Presses a dropdown that opens a dialog to pick from, perhaps types in its search box or opens a group, and clicks an option (or presses Enter on it) | One `select` on the dropdown, on the screen it was pressed on: `option: value=...` when the option carries a value unique in the dialog, otherwise `search:` with the option's words (its first line) when the dialog has a search box, otherwise `option:` with its position among all the dialog's options. The typing, the groups, scrolling, and giving up (Escape, its close button, a click beside it) write nothing (B-56) |
| Picks a radio | One `select` on the radio group, by value when the radios have one, otherwise by position |
| Opens a calendar (by its button, its icon, or the field), moves between months, picks a day | One `pick date`. Today and later are written relative (`today`, `tomorrow`, `in 9 days`). A day in the past is written as that day. A day picked in a calendar that belongs to no date field the tool knows is written as a `click` on the day |
| Clicks a link that leads to another site or opens a new tab | Nothing. The terminal says `(left out: ...)`, because a replay stays in the app's own tab (B-34) |
| Clicks a link with no address that the app's code answers, such as a document title that opens a PDF in a new tab | `click`. A replay closes the tab it opens at once and goes on in the app's tab (B-61) |
| Ticks or clears a checkbox or switch | `check` or `uncheck`, by the state it ends in |
| Chooses a file | `upload` with no `file:` line, so a replay attaches the workspace's sample file. The click that opened the file window is not written |
| Presses Enter in a field, or an arrow key in an autocomplete | `press` with the field as its `target:`. Enter in a form makes the browser click the form's own button: that click is not written, because the person did not make it |
| Presses Enter or Space on a menu item, an option of an open list, or anything else that is not a real button or link | The same step a click on it gives: `click`, or `select` for an option. The browser makes no click for these, the app acts on the key itself, so the listener hears the key |
| Presses Escape, or clicks beside an open dialog or menu to close it | `press: Escape` |
| Scrolls a box (or the page) to its end, and a button, checkbox, switch or radio that was off when the scrolling began turns on (or is the next thing clicked) | `scroll to the bottom`, with the box's own test id, id or name as its target when it has one, otherwise with no target. Its name is the screen's name (B-55) |
| Clicks plain text or empty space, hovers, scrolls in any other way, presses Tab | Nothing |
| Double-clicks, right-clicks, drags, moves a slider, types into an editable area that is not a field | Nothing yet. None of these was seen on the bank's screens. `probe` lists such elements under "not recognised" |

Screens:

- Every message carries the screen it happened on: the address (path only) and whether a
  dialog is open. When that differs from the screen of the step before, `on screen` is written
  first: with `route:` for a page, with `target: dialog` for a dialog. Its name is the main
  heading of the page or dialog.
- A page may change its address a moment before it shows its own content (the Services area
  of the sample bank does). The name of the screen is therefore corrected to the heading the
  page shows later, up to the first thing the person does there.
- The page also reports a new screen by itself once it has gone quiet. The last screen is
  therefore known even when the person closes the window without another click.
- In a journey every `on screen` is followed by `snapshot`, and the journey always ends with
  a `snapshot`. A shared flow (`--flow`) gets `on screen` steps and no snapshots, and always
  ends with `on screen`, so a flow that led somewhere else fails at its own last step.
- A calendar or a dropdown list that pops up is not a screen, and neither is a dialog that a
  dropdown opened to pick from (B-56).

Values:

- A typed value that equals a value in `secrets.local.yaml` is written as its `${...}` name,
  whichever field it was typed in: `${login.username}`, `${login.password}`.
- Anything else typed into a password field is never written. The step gets
  `with: ${recorded.<field>}`, the terminal says which line to add to `secrets.local.yaml`,
  and `lint` reports the name as missing until that is done. The same password typed into a
  second field ("confirm new password") gets the same name. In the login flow the name is
  `${login.password}`.
- What a field holds is looked at when the typing in it is over, not key by key: while the
  keys go down, a field holds the first letters of a password and not the password.
- The recorder takes no trace and no video. Typed text is held in memory until the file is
  written, and nowhere else.

Never written: `go back`, `reload`, and `open` other than as the first step of a flow that is
recorded from the login page.

### 9.3 Targets and labels

The core's page script builds the targets of an element (the ladder of 6.3), best first. A
candidate is kept only when it finds exactly that element on the page as it is, with the
resolver the runner uses. No target is written unchecked.

1. A test id: on the element, or on a wrapper or a part of it that leads to the element.
2. An `id`, then a `name`, when they look hand-written.
3. `link=/path` for a link, `type=password` for the only password field.
4. Structure: the nearest ancestor that has a test id, or a landmark (`dialog`, `menu`, a
   table row, `form`, `main`, `header`, `nav`), then the kind and its position:
   `form > textbox[3]`, `dialog > otp[1]`, `header > link=/servicesHome`. The last of several
   buttons is written `button[last]`.
5. `text=`: only as the last entry of a list, only for an element with visible text of its
   own, and only when that text finds exactly this element.

What is written on the step follows 6.3: a test id, `id` or `name` alone on one line; anything
weaker as a list of the best target, up to two more text-free ones, and the text. With
`write fallbacks: always` in the config every step gets the list.

The label after the command is for people only. For something clickable it is its own first
line of text. For a field it is the text of its `<label>`, or else the nearest text just
before it, which is how the bank labels its fields (SITE_NOTES section 1). With no text at
all the label is the kind and its position, such as `icon button 2`. The boxes of a one-time
password are always labelled `One-time password`. A label is cut at 60 characters.
`aria-label` and `title` may be used for a label, never for a target.

The name after `on screen` is the heading the screen shows, or its address when it shows
none. Two screens have a fixed name instead: the config's `home page` is always "Home" and
its `login page` is always "Login". A home page often greets the person by name, and that
greeting changes with the time of day (B-32). The name is for people; the check uses the
`route:` line.

### 9.4 Where a recording starts and what is saved

| Command | Starts from | Saved as |
|---|---|---|
| `record --name <path>` | A fresh login through `common/login` | `journeys/manual/<path>.yaml`: a journey with `use: common/login` |
| `record --name <path> --after <shared flow>` | The login, then that flow | The same, with both flows under `use:` |
| `record --name <path> --after <journey>` | That journey, replayed from a fresh login | A journey that begins with a copy of that journey's steps, so it still runs alone |
| `record --flow <path>` | The login page, logged out | `journeys/<path>.yaml`: a shared flow whose first step is `open:` with the login page |
| `record --flow <path> --after <flow>` | The login, then that flow | A shared flow that holds only the new steps |

- When the file exists already, the old one is kept beside it as `<name>.yaml.bak`.
- Steps copied from the journey named by `--after` keep their targets, values, `ignore:` and
  `note:` lines. Comments in that file are not copied.
- Before saving, the text is read back through `lint` and what it finds is printed. The file
  is saved even then, because the person's clicks cannot be asked for twice.
- A recording with no steps saves nothing.
- Recording ends when the person presses Enter in the terminal or closes the browser window.
- Ctrl+C ends it without saving.

Playwright's built-in recorder is not used because it puts text-based locators first, where
this tool puts them last.

## 10. Guided flows

A person writes a waypoint file in `guides/`. The compiler logs in, follows each waypoint, and
uses the explorer's form filler wherever it says `fill form`. The result is a normal journey
in `journeys/manual/`.

```yaml
guide: PayNow to a mobile number
use: common/login
go through:
  - Pay & transfer
  - PayNow
  - Mobile
  - fill form
  - Next
  - Confirm
  - fill form
  - Submit
save as: pay-and-transfer/paynow/mobile-happy
```

Each waypoint name is matched against the visible text of the clickable elements on the live
page, in the language the app is showing. This happens once, while compiling. The journey
that is written carries the best target the ladder gives for that element, text-free wherever
one exists, so the text is not needed again at replay.

- A waypoint can also be written as a target (`- target: testid=profile-menu`) for elements
  with no text, such as icon buttons.
- If a name matches more than one element, the compiler stops and lists the matches with
  their targets.
- Free sentences are not understood, because that would need AI.

## 11. Reports

| Report | Contents |
|---|---|
| Run report (`reports/<run-id>/index.html`) | Totals; per journey: passed, failed, blocked, skipped; failure reason; failing step shown inside the journey text; last good step; screenshot; healed steps and steps found by text, with file and line; warnings; link to the trace. Visual differences in their own section, apart from failures. One page that opens offline: styles and the filter are inside it, and failure screenshots are embedded (the first 150 of a run; the rest, the full-size pictures and the traces are files next to the page) |
| Coverage (`reports/coverage.md`) | Screens and routes found, journeys per area, error screens (error dialogs and messages, app crashes, white pages; 7.15), stuck forms, how each tab, dropdown and radio group was treated (variant or value), actions skipped and why, external links not followed, new-tab links skipped, and which journeys use each mock (18.5) |
| Test-id worklist (`reports/testid-worklist.md`) | Per screen: elements without a usable test id, with a suggested id. Elements found only by visible text come first |
| Machine output | `reports/<run-id>/results.json` now, JUnit XML when CI is added |

Pictures of a run are in `reports/<run-id>/pictures/<journey>/`, numbered in the order they
were taken, and failure screenshots in `reports/<run-id>/failures/`. Secret values are masked
in every report file before it is written.

## 12. Visual snapshots

`snapshot` always saves a local screenshot. When Applitools is switched on in the config it
also sends a visual check. The names and settings follow the team's standard (DECISIONS B-46).

- Two modes, chosen by `applitools: mode` in the config:
  - `ultrafast grid` (default, owner decision D-41; the team's own tests use it). The SDK
    captures a DOM snapshot of the page (HTML, CSS and the other page resources) and uploads
    it. Applitools draws the page on its own servers, once for each browser and size listed
    under `applitools: browsers`, and makes the checkpoint there. An entry can also be a
    phone or tablet, such as `iPhone XS portrait`: the page is then drawn in Chrome set up as
    that device (B-54). Layout written in CSS adapts to the device; layout the app picks in
    JavaScript from the window width stays as the laptop drew it.
  - `classic`. The picture is taken in the laptop's browser, at the configured window size,
    and the picture is uploaded.
  A baseline made in one mode should be compared in the same mode.
- In both modes a local screenshot is saved for the run report, first; then the visual check
  is sent.
- **One Applitools batch per journey (or one for the whole run when `batch name` is set, B-53, or one per area or application with `batch split` as well, B-59, B-60), one Applitools test per `snapshot` step** (B-46):

  | Applitools field | Value | Example |
  |---|---|---|
  | Batch name | the journey's title, special characters removed, spaces as `_`, then `_<platform>`. With `batch name` set, that name for one batch holding the whole run (B-53). With `batch split: area` too, `<batch name>_<area in camelCase>` for one batch per area (B-60); with `batch split: application`, `<batch name>_<application name>` (B-59); a journey outside an area folder, `<batch name>` | `Pay_to_cards_happy_Web`, `SG_ABC1_205`, `SG_ABC1_205_payAndTransfer` |
  | Sequence name | `autoExplore_<application name>`; with `batch name` set, `autoExplore_<platform>`; with `batch split` too, `autoExplore_` and the batch's area or application | `autoExplore_payOrTransfer` |
  | Application name | the journey's area (first folder under `generated/` or `manual/`) looked up in `app names`; otherwise the area's words in camelCase; outside an area, `app name` | `payOrTransfer` |
  | Test name | journey title and snapshot name, each in camelCase, joined by `_`; 2, 3 … for a repeat in one journey. `test names: screen only` leaves out the journey. Two journeys with the same title in one application share these names and so their baselines: `lint` and `run` warn about it (B-58) | `payToCardsHappy_transferResultPayNow` |
  | Baseline environment name | `environment name`, or the browser and its size, or the device and its orientation (B-54) | `chrome1440x900`, `iPhoneXS_portrait` |
  | Branch | `branch`, when set | none |
  | Properties | `Platform` and `Application Name`, then each of `tags`; a tag of the same name replaces a built-in one (B-53) | `Web`, `payOrTransfer`, `Country=SG` |
  | Match level, page | `match level` (default `Layout`), always the full page | |
  | Accessibility | `accessibility` (default `WCAG 2.1 AA`, or `no`) | |
  | New tests | saved as the baseline when `save new tests: yes` (default) | |

  The snapshot's name is the name written on the step, or else the current screen's name.
  Camel case: words are split at anything that is not a letter or a digit; the first word
  is lower-case (`OTP` becomes `otp`, `PayNow` becomes `payNow`), the others start with a
  capital.
- In the Ultrafast Grid every browser in `browsers` gets its own Applitools test with its own
  baseline environment name, so baselines of two browsers never mix. `environment name` is
  allowed only with one browser. A device's environment name is its name's letters and
  digits, `_` and the orientation: `iPhoneXS_portrait` (B-54). Every `snapshot` step is sent
  once per entry, so a long list makes a run take longer.
- With the Ultrafast Grid the result of a check arrives after Applitools has drawn the page.
  The runner does not wait for it after each journey. It collects all results at the end of
  the run, and before a pause, and then fills in the "visual differences" section of the
  report: different from the baseline, saved as a new baseline, new and not saved, could not
  be sent, and failed accessibility checks, each with a link to Applitools.
- Targets listed under `ignore:` on a `snapshot` step are passed as ignore regions. In the
  local screenshot they are covered with a flat pink box, so two runs give the same picture.
- A value that is different on every run must be listed under `ignore:`, or every run shows a
  visual difference: a reference number, a time, a greeting that follows the time of day, and
  any date written as `today`, `tomorrow` or `in 7 days` (B-12).
- Local screenshots are taken of the whole page, with animations stopped and the text cursor
  hidden. A run with a window and a run without one give the same pictures: on the sample
  bank 11 or 12 of 13 were identical byte for byte, and the others differed by one colour
  level out of 255 on six to eight pixels at the rounded edge of a border, which no eye and
  no Applitools match level notices (B-18).
- The comparison happens only here, in the runner (`autoexplore run`). `explore`, `record`,
  `probe` and `doctor` never upload, and `run --no-visual` skips the upload for one run.
- A visual difference does not fail the journey (owner decision D-32). Nor does an upload
  error: it is a remark on the journey. After an error that would repeat on every picture (no
  key, a wrong key, server or proxy out of reach), the run sends nothing more and the report
  says why, once.
- **Key, server and proxy** come from the environment, then from the workspace's `.env`
  (git-ignored; only the keys below are read from it), as in the team's own tests:

  | Setting | Read from | Without it |
  |---|---|---|
  | API key | `APPLITOOLS_API_KEY` | `~/.netrc`, `machine applitools.<team>` (`team` in the config, default `playground`) |
  | Server | `APPLITOOLS_SERVER_URL` | `server url` in the config, default `https://eyesapi.applitools.com` |
  | Proxy | `HTTPS_PROXY` | no proxy |
  | Proxy login | `APPLITOOLS_PROXY_AUTH=negotiate`: Kerberos, with the user's own ticket | the proxy's own login, if any |

  The bank's own Applitools host goes only in the `.env` on the bank laptop, never in the
  repository.
- **Kerberos.** Applitools' own package logs in to the proxy with Kerberos (since
  `@applitools/req` 1.12.0); it needs the native `kerberos` package, found from the folder the
  tool runs in. The bank's network blocks the download or build of its native part, so the
  team keeps a prebuilt file for Apple Silicon Macs. That file is copied once into `vendor/`
  at the top of the AutoExplore folder (git-ignored). When `APPLITOOLS_PROXY_AUTH` is
  `negotiate` and `kerberos` cannot be loaded, the run unpacks the file into
  `node_modules/kerberos` before the first upload, by itself and the way npm does, so macOS's
  quarantine mark of a downloaded file is not passed on (B-47). An `npm install` removes it and
  the next run puts it back. If macOS still refuses to load it, `doctor` and the run print the
  `xattr` commands that clear the mark. The file's name and version carry the bank's name and
  are never printed.
- `@applitools/eyes-playwright` (pinned at 1.56.1, B-46) is loaded only when Applitools is
  switched on, so the rest of the tool works without it.
- The provider sits behind a small interface (`visual/provider.ts`), so a local pixel
  comparison could be added later. `visual/applitools/` holds the Applitools provider:
  `names.ts` (every name above, no SDK), `settings.ts` (key, server, proxy, `.env`,
  `~/.netrc`), `kerberos.ts` (the unpacking), `provider.ts` (the SDK calls) and `check.ts`
  (the connection check `doctor` uses).

## 13. Control center

`autoexplore ui` starts a server bound to 127.0.0.1 and opens a page with these sections:

| Section | What a person does there |
|---|---|
| Home | Coverage numbers, last run, things needing attention |
| Explore | Start, pause, resume, stop; choose a visible or hidden browser; live log; edit seed and limits |
| Stuck queue | Get an alert when the explorer is waiting for help on a form; see parked forms; resolve by hand |
| Journeys | Browse common, generated, manual; edit with validation; run one or many |
| Runs | Start a run; choose a visible or hidden browser; pause, resume or stop it; live progress; open reports; re-run failures |
| Record | Start the recorder; watch steps appear; save |
| Guides | Write a waypoint file; compile; review the result |
| Screens | Browse the screens the explorer found (read-only); test-id worklist; pages without mock data |
| Settings | Base URL, browser, login, upload file, Applitools key and server |
| Help | Command reference generated from the command registry |

Every button calls the same function as a CLI command. Nothing works only in the page.

## 14. Command line

Summary only. Every command, its options, what it reads and writes, and worked examples are in
`docs/CLI_COMMANDS.md`.

```
autoexplore init [folder]            create a workspace skeleton
autoexplore doctor [--details]       check Node, browser, base URL, login
autoexplore probe --after <journey> | --manual | <route>  [--popups] [--only <kind>]
                    [--own-classes] [--out <file>]
                                     text-free DOM structure report, to tune adapters on the real app
autoexplore explore [--resume] [--fresh] [--area <name>] [--budget 2h] [--max-journeys <n>]
                    [--when-stuck ask|park] [--only-mocks] [--no-mocks]
autoexplore mocks [folder...]        draft mocks.yaml from the front end's own tests (18.2)
autoexplore run <file|folder> | --all | --failed | --tag <tag> | --resume
                    [--no-visual] [--fresh-login] [--no-mocks]
autoexplore record --name <path> | --flow <path>  [--after <journey or flow>] [--title <text>]
                                     always opens a visible browser
autoexplore guide <guide file>
autoexplore lint [path]              validate YAML; every element step has a target; warn about text targets
autoexplore retarget --from <target> --to <target> [path] [--dry-run] [--include-manual]
                                     change one target in every journey (D-43)
autoexplore commands [--write]       print the YAML command reference, or regenerate docs/YAML_COMMANDS.md
autoexplore report [--run <id>] [--coverage] [--worklist]
autoexplore ui [--port <n>]

Options on every command:  --workspace <folder>   --headless | --headed   --help
```

`doctor` and `probe` are the two commands whose output the owner passes on from the bank
machine, as a photo (D-30). Neither prints anything that comes from the page.

`doctor` reports a flow that fails as the reason from the fixed list of section 8, the file,
the line and the command of the failing step. The message, the targets that were tried and
the step as written can quote the page, so they are printed only with `--details`, each
line marked `detail:`, under a notice that this output is not for passing on (B-32).

A slow app gets time in `doctor` (B-62). "The app answers" (`askTheApp`) waits up to
`first visit to an area`, not a fixed 8 s, and asks a second time after 2 s when the first
try got no answer or a status of 500 or more, as long as both tries fit in that limit. The
login check runs the login flow once with the normal waits. When it fails,
`mayTryLoginAgain` decides on a second try: the failing step is in the login flow's own file,
at or before the first step that types a secret value (with no such step, only the first
step), and the reason is not "Journey file error" or "Unexpected validation error". The
password was then never sent, so a second try cannot count against the account. The second
try, and every check after it, uses a runner whose `step` wait is raised to
`first visit to an area`. The Login lines say what the first try did, as its file, line,
command and reason, never page text.

`probe` describes how one page is built and writes no page content. It exists so adapter
problems on the bank machine can be diagnosed without sharing what the page shows. Built in
Phase 3: `core/inpage/probe.ts` reads the page, `runner/probe.ts` opens the popups, and
`runner/probe-report.ts` writes the text file.

- Written: tag names, roles, `Mui*` class names, attribute names, and the value of a fixed
  list of state attributes, and only when that value is a technical word such as `true`,
  `listbox` or `text`. The list is `role`, `type`, `aria-expanded`, `aria-haspopup`,
  `aria-selected`, `aria-checked`, `aria-pressed`, `aria-disabled`, `aria-invalid`,
  `aria-readonly`, `aria-required`, `aria-hidden`, `aria-modal`, `aria-busy`,
  `aria-autocomplete`, `inputmode`, `autocomplete`, `readonly`, `disabled`, `required` and
  `tabindex`. It is the list `STATE_ATTRIBUTES` in `core/inpage/probe.ts`.
- For every other attribute, and for a state attribute that holds anything but such a word,
  only the shape of the value is shown, such as `digits(13)` or `text(8)`. That is enough to
  see, for example, how a calendar writes its days.
- Never written: visible text, typed values, test ids, names, ids, and addresses other than
  the page's own path. A part of that path that looks like a record number is replaced by
  its shape too (`/accounts/{digits(10)}/details`).
- The app's own class names (not `Mui*`) are counted, and listed only with `--own-classes`.
  They are names chosen by developers, not content, and they are what shows how the bank's
  own components are built. The owner decides whether to include them (B-26).
- The owner shares the report as a screenshot or a photo (D-30). So it opens with a summary
  that fits one screen, every line is at most 72 characters and carries a tag of its own
  (`E3` for the first line of an entry, `E3a`, `E3b` for the lines under it), elements built
  the same way share one entry with a count, and `--only` limits it to one kind of component.
- With `--popups` each dropdown, autocomplete and date picker is opened once, the part of
  the page that appeared is described together with what the adapter found in it (options,
  days), and Escape closes it. At most four of each kind are opened. If one does not close,
  no more are opened. Nothing is picked, typed or submitted.
- On the bank app a page cannot be opened by its address after login (D-42), so `probe` gets
  to the page by replaying a journey (`--after`) or by letting a person click there
  (`--manual`). The `<route>` form is refused while `back and reload log out: yes` is set.

### 14.1 Headless mode (owner decision D-23)

Headless means the browser runs with no window on screen. Every command that opens a browser
can run this way: `explore`, `run`, `guide`, `probe` and `doctor`. The only exceptions are
`record` and the stuck-queue "Resolve" step.

| How | Effect |
|---|---|
| `--headless` on `explore`, `run`, `guide`, `probe` or `doctor` | No browser window for this command |
| `--headed` on the same commands | Show the browser window for this command |
| `show window: yes` or `no` in `autoexplore.config.yaml` | The default when neither flag is given |
| "Show browser" switch in the control center | Same choice, per explore or run |

- The page is given the same fixed size in both modes (`window size` in the config), so
  screenshots and Applitools snapshots are the same whether the window is shown or not.
- Pause, resume, reports and failure screenshots work the same in both modes.
- The recorder, the stuck-queue "Resolve" step, `probe --manual` and the explorer's `ask`
  mode always show the window, because a person has to click in it.
- Headless suits long unattended runs: it does not take over the screen or steal keyboard
  focus, and it is usually a little faster.

## 15. Configuration files

```yaml
# autoexplore.config.yaml
app:
  base url: http://localhost:3000
  login page: /
  home page: /accountsDashboard
  back and reload log out: yes   # the tool then moves only by clicking after login
browser:
  use: chromium            # or: chrome (the installed one)
  show window: yes         # no = headless. --headless and --headed override this per command
  window size: 1440 x 900  # same in both modes, so snapshots match
  block other sites: yes   # requests to hosts other than the app and localhost are stopped in the browser (6.7)
  allow sites: []          # hosts allowed even so, like cdn.example.com or *.example.com
test id attributes: [data-testid]
targets:
  write fallbacks: when weak   # or: always. "when weak" = only when the best target is not a test id, id or name
timeouts:
  step: 15 seconds
  first visit to an area: 10 seconds   # lazy-loaded parts of the app
  settle quiet time: 300 ms
busy indicators: []          # extra targets that mean "still loading", e.g. [testid=page-loader]
run:
  one at a time: yes
  reuse login across journeys: yes   # no = a fresh login for every journey, same as --fresh-login
  save a trace on failure: yes       # a Playwright trace next to the failure screenshot
mocks:                       # other answers for chosen API calls: section 18
  e2e folder: ''             # the front end's e2e folder, from this folder or absolute. Empty: no mocks
  constants file: constant.ts      # in that folder: API_ROUTE, RESPONSE_MAPPING, RESPONSE_MESSAGE
  try mocks on: shortest journey   # or: every journey (that makes the mock's call)
  explore new things: yes          # click the new buttons a mock brings and write their journeys (18.6). no: leave them
  budget: 30 minutes         # how long one explore may try mocks
applitools:                  # names and sources: section 12 and DECISIONS B-46
  enabled: no
  mode: ultrafast grid       # or: classic (picture taken on the laptop)
  browsers:                  # ultrafast grid only; classic uses the laptop's browser
    - chrome 1440 x 900      # a browser (chrome, firefox, safari, edge) and its size
    - chrome 1280 x 720
    - chrome 768 x 1024
    - firefox 1440 x 900
    - firefox 1280 x 720
    - firefox 768 x 1024
    - edge 1440 x 900
    - edge 1280 x 720
    - edge 768 x 1024
    - iPad portrait          # or a phone or tablet, portrait or landscape (B-54)
    - iPhone XS portrait
    - Pixel 5 portrait
  server url: https://eyesapi.applitools.com   # APPLITOOLS_SERVER_URL wins
  team: playground           # picks the key in ~/.netrc when APPLITOOLS_API_KEY is not set
  platform: Web              # in batch names and the Platform property
  app name: Demo Bank        # for journeys outside an area folder
  app names:                 # area (top menu item) and its Applitools application name
    Pay & transfer: payOrTransfer
  test names: journey and screen   # or: screen only
  environment name: ''       # empty: the browser and its size, like chrome1440x900
  branch: ''                 # empty: no branch
  batch name: ''             # empty: one batch per journey. Set, like SG_ABC1_205: one batch for the run (B-53)
  batch split: area          # with a batch name: one batch per area, <batch name>_payAndTransfer; or application, no (B-59, B-60)
  tags: {}                   # Applitools properties: Country: SG lines, [Country=SG, Release=R1], or Country=SG; Release=R1
  match level: Layout
  accessibility: no         # or: WCAG 2.1 AA, WCAG 2.1 AAA, WCAG 2.0 AA, WCAG 2.0 AAA
  save new tests: yes        # a test with no baseline becomes the baseline
  at once: 15                # Ultrafast Grid tests drawn at the same time
```

These are the values `autoexplore init` writes (B-51, B-54), except that it writes
`app name: My app` and an empty `app names: {}`. Every setting except the three under
`app` that name the address, the login page and the home page can be left out; the values shown
above are then used, except five: `first visit to an area` is then 60 seconds, `accessibility`
is WCAG 2.1 AA, `app name` is AutoExplore, `browsers` is `[chrome 1440 x 900]` and
`at once` is 5. A setting the tool does not know
is refused with its line number and the closest known name. Times are written as `300 ms`,
`15 seconds` or `5 minutes`.

A value written as `${...}` in a journey comes from `secrets.local.yaml`, or from the settings
above (`${app.base url}`). An environment variable wins over both: `${login.password}` is read
from `AUTOEXPLORE_LOGIN_PASSWORD` when that is set, which is how CI will pass secrets.

**What the seed file is.** `explore.seed.yaml` is a small settings file that a person fills in
once before the first crawl. It gives the explorer its starting hints: where to start, what
never to click, which dropdowns are only data lists and which should have every option tried,
the limits of the crawl, the OTP to type, the file to upload, whether to ask a person or
park the form when it gets stuck, and the words that mark an error screen. `autoexplore init` creates it with sensible defaults. It can
be edited in a text editor or on the Explore page of the control center. It is the "little
human help up front" part of the plan, and it is also where a person overrules a decision the
explorer made about a tab or a dropdown (7.6).

```yaml
# explore.seed.yaml
entry points: [Accounts, Pay & transfer, Wealth, Services]
do not click:
  - Log out
  - route: /auth/logout
  - external links
  - links that open a new tab
dropdowns:
  pick one at random: [From, To, Payee, Pay from]
  try every option: [Choose a card]
limits:
  steps per journey: 25
  options to try: 10
  rows per list: 1
  total screens: 600       # the real app has about 300 to 400 (owner estimate)
when stuck: ask            # or: park. "ask" waits for a person, then parks the form
ask timeout: 5 minutes
verify new journeys: yes   # run each new journey once from a fresh login before saving it
otp: "123456"
upload file: fixtures/sample-upload.pdf
random seed: 20261206
error words:               # a dialog or page message with one of these is an error screen (7.15)
  - Something went wrong
  - Try again later
  - Unable to
  - An error occurred
  - An error has occurred
  - Service unavailable
  - Temporarily unavailable
  - Page not found
```

```yaml
# data-rules.yaml
rules:
  - field looks like: [amount, amt]      # a word in the test id, name, id or English label
    use: "25.00"
    invalid: ["0", "-5", "abc", "999999999999"]   # for negative journeys (Phase 6)
  - field looks like: [mobile, phone]
    use: "+6581234567"
  - field looks like: [email]
    use: test.user@example.com
  - field looks like: [purpose]
    use: value=OTH                       # a dropdown or radio group: as the "option:" line
  - field looks like: [when, date]
    use: in 7 days                       # a date: as the "date:" line
  - on screen: Enter payee's details     # one field of one screen; learned from a person
    field: Payee city
    use: Singapore
```

The first rule that matches a field wins: rules for one field of one screen, then the
`field looks like` rules in file order, then the tool's few built-in rules (7.14). `use:` is
written as the step writes it, and a `${...}` value stays as written, so a rule can point at a
secret without the secret landing in a journey: `use: ${login.password}`.

## 16. Road to CI

Nothing in the design needs a person or a screen: explorer and runner have a headless mode
from the start (14.1), the runner has exit codes and machine-readable results, and the control
center is optional. To add CI later: JUnit output, and optional sharding of the journey list
across machines. Mocks run there as on the laptop (18.7).

## 17. Security and privacy

- The server binds to 127.0.0.1 only.
- No telemetry and no outbound calls except Applitools when enabled. In Ultrafast Grid mode
  that upload holds the page's HTML, CSS and resources, not only a picture. In classic mode it
  holds the picture.
- The Applitools key, server and proxy come from the environment, a git-ignored `.env` or
  `~/.netrc` (12). `doctor` and the logs say where each came from, never the value or the
  address. `vendor/` (the bank's prebuilt `kerberos` file) is git-ignored and never copied
  into the repository.
- Secrets come from `secrets.local.yaml` or environment variables and are masked in logs,
  reports and recorded journeys (`${login.password}`). Every report file is passed through
  the mask before it is written, so a secret that the app itself echoed in an error message
  is covered too.
- A trace records what was typed. The runner therefore starts the trace only after the login
  flow has finished, and does not record a trace at all for a journey that types a `${...}`
  secret (for example a change-password journey). Such a journey still gets its failure
  screenshot.
- The front end's e2e folder is only read: its TypeScript files as text, never run, and its
  JSON files as answers for calls in the tool's own browser. `.autoexplore/mocks.json` holds the
  addresses of the calls journeys make; like the rest of that folder it stays on the machine.
- Screenshots, traces and reports stay in the workspace. Traces can contain page content, so
  `reports/` is git-ignored by default.
- `workspaces/mock-bank/secrets.local.yaml` is the one secrets file that is committed, on
  purpose: it holds the public demo login of the sample bank, which is also printed on its
  login page (B-10). Every other `secrets.local.yaml` stays git-ignored.

## 18. Mocks: other answers for chosen API calls

Owner decision D-49, built as B-65. One page can look different depending on what its API
answers: no cards, a zero balance, an error, an extra button. The front-end team already keeps
such answers as JSON files next to its own Playwright tests. AutoExplore uses those files: it
answers the chosen API calls in its own browser and lets every other call through.

**The fixed rule (owner).** The first run of anything uses the app's own mock server, with no
call answered by the tool. That is the *default* data. Mocks come only afterwards, and only for
a journey that makes the mock's call. `explore` crawls and writes journeys with the default
data and tries mocks after that. `run` plays every journey with the default data first and the
mocks after them. A session without a mock registers no answer at all (`Session.fresh`), and a
regression test counts the calls that reach the server.

Part 1 uses mocks on journeys the tool already knows (18.1 to 18.5, B-65). Part 2 explores the
new buttons and screens a mock brings (18.6, B-66). A third part is an idea, not approved and
not built: an explore of its own for login mocks.

### 18.1 The files

```
<front end>/e2e/                  read only, never run and never changed by the tool
  constant.ts                     API_ROUTE: name to address pattern. RESPONSE_MAPPING: name to
                                  response code. RESPONSE_MESSAGE: name to description
  <area>/*.spec.ts                the team's tests, from which `autoexplore mocks` drafts
  <area>/mocks/*.json             the answers
<workspace>/
  autoexplore.config.yaml         mocks: e2e folder, try mocks on, budget, explore new things (section 15)
  mocks.yaml                      the mocks, by name. Written by `autoexplore mocks`, edited by people
  journeys/generated/**           a journey says which mocks it is played with: `run with:`
  reports/mocks-not-drafted.md    tests whose data is made in code, with file, line and title
  .autoexplore/mocks.json         machine state: the calls each journey makes, and what was tried
  .autoexplore/explore-mocks/     machine state: the crawl under each mock (18.6)
```

`mocks.yaml`, one entry per mock:

```yaml
card-empty:
  PRODUCT_CARD_DETAIL: accounts/mocks/product-card-detail-empty.json
balance-zero:
  CORE_BALANCES: accounts/mocks/balance-zero.json
  try on: every journey
details-error:
  CORE_BALANCES: accounts/mocks/balances.json
  GET_ACCOUNT_DETAILS:
    file: accounts/mocks/account-details.json
    response code: GENERAL_EXCEPTION     # a name from RESPONSE_MAPPING, or a code in quotes: "99999"
    response description: GENERIC_ERROR  # a name from RESPONSE_MESSAGE, or a text in quotes
  main api: GET_ACCOUNT_DETAILS
card-blocked:
  PRODUCT_CARD_DETAIL: accounts/mocks/card-blocked.json
  skip: yes
```

- An API is written by its name in `API_ROUTE`; its file is relative to the e2e folder. An
  optional `status:` sets the HTTP status (200 when left out).
- Several APIs under one name are one mock: all of them are answered together.
- **The main API** of a mock decides which journeys it is tried on and whether it was used. It
  is the one under `main api:`, else the last one with a response code, else the last one. The
  others are set-up for it.
- A code or description of one word without quotes is a name from `constant.ts`. In quotes, as a
  number or as several words it is the text itself.
- `response code` and `response description` are written at
  `serviceResponse.responseHeader.responseContext` of a copy of the JSON. The file is never
  changed. A file without that place, a name `constant.ts` does not have, and a name that
  stands for several codes are mistakes with a line number.
- `skip: yes` switches a mock off everywhere and keeps the draft command from adding it again.
- `default` is not a name a mock can have. One mock is used at a time; mocks are not combined.

`constant.ts` and the tests are read as text with the TypeScript parser (`src/mocks/`,
`typescript` is a dependency of the engine for this). Nothing in them is run.

### 18.2 The draft command

`autoexplore mocks [folder...]` reads the team's test files and adds what it finds to
`mocks.yaml`. It only adds: text that is there is never changed. An entry with the same APIs,
files, codes and descriptions counts as there, whatever its name.

It reads each object that has `[API_ROUTE.NAME]` as a key, in a file that calls `test` or `it`.
A value it understands is: an imported JSON file; that file through
`overrideResponseCodeAndMessage({ mock, responseCode, responseDescription })`; or an object that
spreads one imported file at every level and sets only the code and the description. Anything
else (a function call, `structuredClone` with changes, also through a loop or a second name,
another changed field) cannot be read without running it, so the test is not drafted. It is printed and saved in
`reports/mocks-not-drafted.md`, so that nothing is left out in silence.

The name of a draft is the main API's file name, with the name of the code when one is set, or
of the description when only that is set.

### 18.3 Answering the calls

`Session.fresh(mock)` opens a new browser context, then registers one Playwright route that
matches only the mock's address patterns. It wins over the "block other sites" route, because
the route registered last is asked first. Patterns are matched the way Playwright matches them
(`mocks/glob.ts`); of two patterns in one mock that match the same call, the last listed wins.
Service workers are blocked in such a session, because a call they answer never reaches a
route. The mock is there from the first page on, so it also covers the calls of the login and
the home page. It goes away with the context: a session with a mock is never reused.

The session counts the calls it answered per API. Of two names in one mock with the same address
only the last answers, so that one counts as the main API when either is. An answer with status 500 that the tool gave
itself is not an app error.

### 18.4 `run`

`run with: [default, card-empty]`, a line at the top of a journey under `use:`, plays the
journey once with the default data and once with each mock. Without the line it is played with
the default data only. The run plans all default plays first, then all plays with a mock, each
with its own fresh login. That keeps the fixed rule and the reused login of section 8.

- A play is planned as `<journey id>@<mock>`, so resume, `--failed`, pictures and results are
  per journey and mock. `--no-mocks` leaves the plays with a mock out, and so does `skip: yes`.
  With `--resume` it takes the plays with a mock that are left out of that run for good.
- A mock that breaks a shared flow counts once towards the "three times in a row" that ends a
  run early (section 8), because it breaks the flow in each of its plays.
- The play fails with "Mock not used" when all steps passed and the main API was never called.
  The detail says so when a call matched except for its `?...` part.
- The Applitools test name gets the mock's name at its end: `openCard_cardDetails` and
  `openCard_cardDetails_cardEmpty`. Default names do not change. A mock that is renamed starts
  new baselines.
- A mock that cannot be used (its file is gone) fails its own play only. A wrong `e2e folder`
  or a `mocks.yaml` that cannot be read is a setup mistake (exit code 2), but only when a
  journey of the run names a mock.

### 18.5 `explore`

After the crawl and the writing of the journeys, `explore` tries the mocks
(`explorer/mocks/`). `--only-mocks` does only this part, on the journeys that are there, with
no crawl. `--no-mocks` leaves it out.

1. **Which calls a journey makes** is read from its replay after a fresh login with the default
   data, not from the crawl, because an app can keep answers from page to page. The calls until
   the login has finished, which include the home page's, are kept apart from the calls of the
   journey's own steps. A journey that was replayed when it was written needs no second replay.
2. **Which journeys a mock is tried on**: those whose own steps call its main API. When the
   login or the home page calls it, the home page alone counts as a journey too, with no click
   (`home/home-page.yaml`, written only when a mock needs it).
   - `shortest journey` (the default) takes the one with the fewest steps. When the mock changes
     no text there, the next one is tried, up to three; if none shows a change, the first is kept.
   - `every journey` takes all of them. A journey where only the login makes the call is taken
     too when the mock changes a text on one of its pictures.
   `try on:` of the mock wins over `try mocks on:` of the config.
3. **The try**: a fresh login with the mock, then the journey's steps.
   - All steps work: the mock's name goes into the journey's `run with:` line.
   - A step cannot be done after the mock's call was answered, or its button has other words now
     (18.6): the mock leads somewhere else. A
     journey of its own is written next to the first, `<name>-with-<mock>.yaml`, with the steps
     that worked, a check of the screen it ends on, a snapshot, and `run with: [<mock>]`. It is
     replayed once with the mock before it is trusted. It is a normal journey, not one of
     `_errors/`, because the mock causes the error screen on purpose.
   - The login itself fails: the mock belongs to the login. It is listed and not used.
   - The page turns white, or the main API is not called: listed with the reason.
4. **What was tried is remembered** with a hash of the mock (its APIs and JSON) and of the
   journey's steps. Only new or changed pairs are tried again, and once more those tried before
   exploring was built or while it was switched off (18.6). `--only-mocks` also tries again what
   failed or was not called the last time, because the app itself may have changed. When a
   journey's steps change, its own-journey twins are tried anew, and retired when they no longer
   hold or the journey no longer makes the call. A name in `run with:` that `mocks.yaml` no
   longer has is taken out of generated journeys, as long as there is a `mocks.yaml`. Files under `journeys/manual/` are never
   changed; a manual journey that names a mock counts as using it.
5. **Budget**: `mocks: budget`, 30 minutes when left out, apart from the crawl's `--budget`.
   With `--only-mocks`, `--budget` sets it. What was not reached is listed, and
   `explore --only-mocks` goes on. Ctrl+C ends the part after the journey in progress (exit code
   130). A login that fails with the default data ends it too (exit code 1).

The coverage report has a section "Mocks": each mock, the journeys that use it, or why none
does.

A mock can change which item sits at a place. A step with a position target
(`main > card[2]`) then acts on whatever is there now. The remedy is the same as elsewhere: a
test id.

### 18.6 Exploring what a mock brings

A mock can show things the app's own data never shows: with `card-blocked` the card's page has
a button "Unblock card", and behind it a dialog and a result screen. After a mock was tried on
a journey (18.5), `explore` clicks what is new there, and only that, and writes a journey for
each new way it finds. The fixed rule holds: this comes after the crawl and the journeys with
the app's own data, and it is part of the same mock pass.

**What is new.** Each replay notes, for every screen it checks, what can be clicked there: the
element's key (7.13), its kind and its words. The replay with the default data, the saved crawl
and the other replays together say what the app shows by itself (`explorer/mocks/known.ts`).
Under the mock an element is new when that screen never showed it:

- Its key is not known there, and no element of the same kind has the same words. An element
  that only moved, because the mock put something above it, is not new. A test id or a link
  address says what the thing is, so there an unknown key is enough.
- Or its place or test id is known but it now has other words: "Block card" became "Unblock
  card". A link to the same address is the same link, whatever it says.
- Numbers, amounts and dates do not count as words, so a card with another balance is not new.
  Any item of a list stands for the list, as in the crawl (7.7), also when one card or row is
  left of it.
- A form is new when its set of fields is, or when its main button has other words.
- A button that has other words in the same place also ends the try of 18.5: the journey that
  clicks "Block card" stops before "Unblock card" and ends on that screen, and "Unblock card" is
  explored from there. The journey that ends there is titled after that screen. This goes for a
  `click` on a button, icon button, tab or menu item whose old words are a label the app itself
  shows; links, cards and rows can show data, so other words on them are no other thing.
- On a screen the app never shows by itself, everything is new. A dialog is told by its
  heading too, and one that a new button opens always counts as new: "Unblock card?" has the
  Confirm and Cancel of "Block card?". A page that a default journey
  checks by its address, but of which nothing else is remembered on this machine, counts as
  known, with nothing new on it.
- A mock that shows nothing new costs nothing more: the try itself has told so.

**The crawl under the mock** (`explorer/mocks/explore.ts`) starts once every mock was tried, so
that a large new area never keeps the others waiting. It is the crawl of section 7 with a
state of its own and three differences:

1. Every login is made with the mock.
2. It starts with the journey: its steps are done one by one, and each screen on the way is
   recorded. The new things found on these screens are where the crawl starts from. What the
   journey itself clicks is not new, except a form the mock changed. Unlike in the crawl of the app's own data, the heading of
   a dialog is part of its identity (6.4), so the Confirm of two dialogs built alike is
   clicked in both.
3. What is known is recorded with the status `known` and never clicked, the top menu
   included. So a new button that leads to a page the app shows anyway ends there.

The first new thing is clicked after a fresh login, by the shortest way to it, as its journey
will do it: what the walk itself did (a saved setting) must not show.

Everything else is as in section 7: forms are filled by the data rules, the do-not-click list
holds, a page further on that is new is explored in full, Go back and Cancel are tried and
not kept. Nothing on an error screen or error popup is clicked (7.15): the journey of 18.5
ends on it (the owner's choice, 31 Dec 2026).
Nobody is asked to fill a form under a mock: one that cannot be passed is listed.

**The journeys.** One for each end the new things lead to, as in 7.14. A new button also gets
one when it changes nothing the tool can tell apart (a text on the same page), when it leads to
a screen that looks like another one, or when the form it leads to cannot be passed. Only a way back gets none: Cancel, Close, a button that
leads to a screen the journey already showed.

- The file stands next to the journey it started from:
  `<name>-with-<mock>-<the new button>.yaml`, such as `main-with-card-blocked-unblock-card.yaml`,
  with `run with: [card-blocked]`. The title is the screen the button is on and the button:
  "Card details, Unblock card".
- It holds all steps from the login on, but pictures only the screens from the new button
  onward. The screens before it are pictured by the journey it started from, under the same mock.
- Each is replayed once with the mock before it is trusted. One that fails goes to
  `_unverified/`. One that runs into an error screen after the new button goes to `_errors/`
  without a replay:
  the mock did not ask for that error, the app's own data lacks an answer. `run` skips both.
- A journey keeps its file name when the exploring is done again, and a file whose steps are
  the same is left as it is (`explorer/mocks/found.ts`).
- A replay is compared with the crawl's first visit to find what changes from run to run, as in
  7.14, but only where the journey comes to the screen the way that visit did. A screen it
  comes back to after doing something says so in other words, and the picture is for those.

**What is remembered** (`.autoexplore/mocks.json`): for each mock and journey, the new things
that were explored, the files, and the forms that could not be passed. A new thing met again
on another journey with the same mock is not explored twice, unless that journey is gone (a
dialog that a new button opens is always looked through). When the mock or the journey
changes, it is explored again and files that no longer hold are retired. The crawl's state is in
`.autoexplore/explore-mocks/<mock>/`: when the budget ends in the middle, the journeys found so
far are written and the next `explore --only-mocks` goes on where it stopped.

- The time counts towards `mocks: budget`. When it is used up, the journeys found so far are
  still written.
- `mocks: explore new things: no` in the config switches this part off.
- `explore --only-mocks --fresh` forgets what was tried and tries every mock again. It is for
  the day the app itself has changed while mocks and journeys have not.

The coverage report's "Mocks" section adds, per mock, what was found, forms that could not be
passed and white pages.

### 18.7 In CI

The job starts the front end and its mock server and runs `autoexplore run`, as on the laptop.
`mocks.yaml` and the `run with:` lines are committed, and the front end's e2e folder is found
through the config. No explore is needed there.
