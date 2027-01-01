# Build plan

Status: approved by the owner on 7 Dec 2026. **Phases 1 to 5 are done, and Checkpoint A
has passed (8 Dec 2026). The explorer maps the app, fills forms, writes journeys and asks a
person about a form it cannot pass. Checkpoint B, a crawl of one area of the bank app, is
under way and is the owner's (`docs/HUMAN_EFFORT.md`, section 8.2); what its first round
found is fixed (B-42), and so is what its second round found (B-43, B-45). On 10 Dec 2026
the owner pulled the Applitools upload (part of Phase 9) in between the phases; it is built
(B-46 to B-48) and worked on the bank laptop the same day, so Checkpoint B goes on from the
owner's rerun of step 4. That rerun found error screens the crawl kept going back to, now
recorded once and not explored (B-49), and the owner asked for journey names without
"-happy" (B-50). On 11 Dec 2026 `init` got the owner's defaults and a sample `.env` (B-51),
and the README was rewritten for first-time users. Journeys that went back from the review
screen and never confirmed are fixed (B-52: ways back cut out, every form journey goes on to
the end of its flow, filled forms are photographed); the owner then reruns step 4 again.
On 30 Dec 2026 Part 1 of mocks was built (B-65, D-49), and on 31 Dec 2026, after the
owner's test, Part 2 (B-66, see "Mocks" below), which now waits for the owner's test.**
Each later phase starts only when the one before it meets its exit criteria.

Sizes are relative (S, M, L, XL), not dates.

## How each phase is done

1. Update the docs for anything the phase changes.
2. Write the code in the folders named in ARCHITECTURE.md.
3. Unit tests for logic (`npm test`); end-to-end tests against the mock bank (`npm run e2e`,
   which runs the exit checks of the phases built so far).
4. Show the result on the mock bank.
5. Log new decisions in DECISIONS.md and tick the phase here.

What the owner is expected to do at each checkpoint, and what to send back, is listed in
`docs/HUMAN_EFFORT.md`, section 8.

The code stays in the local `AutoExplore` folder. No GitHub repository is created and nothing
is pushed until the owner says so, which is planned for when the initial code is done (D-26).

## Phases

### Phase 0: plan and documents (S) — done, approved 7 Dec 2026

- Deliverables: `CLAUDE.md`, and in `docs/`: ARCHITECTURE, YAML_COMMANDS, CLI_COMMANDS, PLAN,
  DECISIONS, SITE_NOTES, OPEN_QUESTIONS, HUMAN_EFFORT.
- Exit: owner approves the plan. The questions needed before Phase 1 were answered on
  7 Dec 2026 (see OPEN_QUESTIONS, "Answered").

### Phase 1: project skeleton and mock bank (L) — done, 7 Dec 2026

What the two things are for:

- **Mock bank.** A sample banking website built for this project and run on the development
  laptop. The real bank app cannot be reached from where the tool is built, so the tool is
  built and tested against this stand-in. It is a practice ground only: it never goes into
  the bank's app, and the tool does not depend on it. On the bank machine the tool is pointed
  at the real localhost.
- **Ground truth.** The answer key for the mock bank: a list of every screen and every journey
  the mock contains. After the explorer crawls the mock, what it found is compared with this
  list. That gives a measured score ("found 47 of 50 screens") and shows exactly what was
  missed, before anything is tried on the real app, where no such list exists.

**The owner prepares neither of these.** Both are built by Claude in this phase. The ground
truth is produced from the mock's own list of screens and flows, so the two cannot drift apart.

- Repository skeleton, TypeScript, lint, test setup, the module-boundary lint rule.
- `apps/mock-bank`: every route, flow and component in SITE_NOTES section 5, with a language
  toggle before login, white pages, half test-id coverage, lazy-loaded areas.
- The mock copies three behaviours the owner described on 7 Dec 2026, so the tool is built
  against them from the start: a reload, the back button or a typed address logs the session
  out (D-35); dropdowns, date pickers and the autocomplete are the mock's own wrapped
  versions, not stock Material UI (D-38); and at least one area loads slowly the first time.
- Flows that are **not** in the owner's photos, because the photos show only part of the real
  app: add, edit and delete payee; pay bills; a file upload; a multi-step form with a
  checkbox to accept terms. These test the tool on screens it was not designed around.
- `apps/mock-bank/GROUND_TRUTH.md`: the list of every screen and every journey the mock
  contains. This is the yardstick for the explorer.
- Exit: the mock runs on `localhost:3000`; a person can complete PayNow, own-account transfer,
  SRS contribution, change password and manage notifications by hand in both languages.

Result on 7 Dec 2026:

- Built: the skeleton; the engine's nine modules as empty folders with the boundary table,
  lint rule and test; the sample bank with 32 pages, 12 white pages and 5 dialogs; its
  generated answer key with 25 positive journeys, 12 white-page journeys, 62 negative cases
  and 16 rules across fields.
- Checked: type check, lint and 31 unit tests pass on Node 22 and Node 24. `npm run mock:e2e`
  drives a real Chrome through every flow of the answer key with the same steps in English
  and in Chinese, using no visible text, plus the three ways a session ends and both kinds of
  white page: 21 checks per language, all passing, against the development server and
  against the production build.
- The exit says "by hand". The five named flows were completed in a real browser by the
  check above, with the clicks and typing a person would use. The owner can repeat them by
  hand at any time with `npm run mock`; nothing is waiting on that.
- Found while building, and now part of Phase 2: on a lazily loaded page the address changes
  before the new page is on screen, and in three areas of the sample bank no loader shows
  (DECISIONS B-04, ARCHITECTURE 6.5).
- Moved to Phase 2: the sample bank's workspace files (config, seed, shared login and
  go-home flows), so they are written together with the code that reads them (B-09).

### Phase 2: core and runner (L) — done, 7 Dec 2026

- Core: YAML parsing with line-numbered errors, command registry, target grammar and locator
  ladder with the target written on every step (D-25), MUI adapters, settle with the longer
  first-visit limit and configurable loading indicators (D-40), settle that also waits for the
  page itself to change after the address changed (B-04), blank detection, config and secrets.
- `workspaces/mock-bank/`: config, seed, data rules, an example secrets file, and the shared
  flows `common/login` and `common/go-home` for the sample bank (B-09).
- Runner: `use:` flows, one login reused across a run with `common/go-home` between journeys
  and `--fresh-login` to switch that off (D-36), movement by clicking only (D-35),
  manual-over-generated rule, failure classifier, screenshots, trace on failure, pause and
  resume (`--resume`), `--failed`, headless mode (`--headless`).
- Report: one self-contained HTML page with pass, fail, reason, screenshot.
- `autoexplore run`, `lint`, `retarget`, `doctor`, `commands`, `init`, `report`. `run` and
  `doctor` accept `--headless` and `--headed`.
- Exit:
  - Five hand-written journeys, each with a target on every step, pass on the mock.
  - The same files pass unchanged with the mock switched to the second language.
  - A journey broken on purpose in five different ways yields the five right failure reasons.
  - A step whose first target no longer matches passes as "healed" through the next target in
    its list, and the report gives the file and line.
  - `lint` reports a step that touches an element but has no `target:` line.
  - `retarget` changes one target in every journey that uses it, leaves `manual/` alone unless
    asked, and changes nothing with `--dry-run` (D-43).
  - A run of several journeys logs in once; a journey run alone logs in first; the journey
    after a failed one starts with a fresh login; `--fresh-login` logs in every time. The
    results are the same in all cases.
  - No journey step and no runner action uses back, reload or a typed address after login.
    `doctor` reports correctly which of the three log the mock out.
  - An element that has no text-free target is found by its visible text, reported as
    "found by text" (or "healed by text" when the text was the fallback that worked, B-15),
    warned about by `lint`, and listed first in the test-id worklist.
  - A run paused midway, and a run killed midway, both resume and finish with one report, no
    journey skipped and no finished journey run twice.
  - The same run with `--headless` and with `--headed` gives the same results and the same
    screenshots.
  - `docs/YAML_COMMANDS.md` is regenerated from the registry and matches.

Result on 7 Dec 2026:

- Built: the engine's `core`, `runner`, `report`, `visual` (local screenshots) and `cli`
  modules; 28 journey commands; the seven terminal commands listed above; the sample
  workspace with its config, seed, data rules, the two shared flows and five journeys.
- Checked without a browser: type check, lint and 114 unit tests pass on Node 22 and Node 24.
- Checked in a real Chrome: `npm run e2e` runs 14 checks that drive the real `autoexplore`
  command against the sample bank, and all pass, on Node 22 and on Node 24 from a clean
  `npm ci`. Each exit line above is covered:

  | Exit line | What the check saw |
  |---|---|
  | Five journeys pass, a target on every step | 5 passed, 93 steps, 13 pictures, `lint` clean |
  | Second language, files unchanged | 5 passed in Chinese, step for step the same results |
  | Broken on purpose | Seven journeys, seven right reasons: Element not found, Wrong screen, Element disabled, Unexpected validation error, Blank page, Check failed, and Blank page with the app's error quoted |
  | Healed | Passed on the second target; terminal and report give the file and line 13 |
  | `lint` and a missing target | Named the step, the file and line 9, and how to fix it |
  | `retarget` | `--dry-run` wrote nothing; two generated files changed, comments kept; the manual file changed only with `--include-manual`; all three then passed |
  | Logins | 1 login for five journeys; 1 for a journey alone; 7 for seven failing journeys; 5 with `--fresh-login`; the same results step for step |
  | Clicks only | The one typed address of a run is the first step of the login flow; a test reads the source for any other |
  | `doctor` | Reload, back and typed address all reported as logging out; a config that says otherwise is reported with the fix |
  | Found by text | Reported in the terminal and the report, warned about by `lint`, first in the worklist |
  | Pause, stop, kill | All three resumed and finished: one report, no journey skipped, none run twice |
  | With and without a window | Same results; 11 or 12 of 13 pictures identical files, the others differing by one colour level out of 255 on six to eight pixels (B-18) |
  | Help page | A unit test fails when `docs/YAML_COMMANDS.md` and the tool disagree |

- Also checked: three blocked journeys in a row stop the run; `--failed` runs what did not
  pass; a password given through the environment is masked in the terminal and the reports;
  no trace holds the login password.
- Found while building, and fixed: Playwright closes the browser on the first Ctrl+C unless
  told not to, which broke "pause"; the dashboard greeting and time, and a date written as
  `tomorrow`, change every run and are now left out of the sample snapshots (B-12).
- Measured on the sample bank: a journey of 12 to 25 steps takes 4 to 8 seconds with a shared
  login, and a login adds about 2 seconds.
- Left for later phases, as planned: `record` and `probe` (Phase 3), `explore` (4 and 5),
  `guide` (7), `ui` (8), Applitools (9). They answer "not built yet".
- New note for Phase 5: the explorer must add a relative date it fills to the snapshot's
  `ignore:` list by rule, because visiting the screen twice on one day cannot reveal it (B-12).

### Phase 3: recorder (M) — done, 7 Dec 2026

- Event capture in the page, step merging (typing, dropdowns, dates, OTP), a target on every
  step, automatic `on screen` and `snapshot`, save to `manual/`.
- `autoexplore record` (always a visible browser), `autoexplore probe` (accepts `--headless`).
  The `probe` report is laid out to be shared as a photo: one-screen summary, short numbered
  lines, `--only` for one component (D-30).
- Exit: a person records the PayNow flow by clicking; the saved journey uses a text target
  only where no text-free one exists, passes in both languages wherever its targets are
  text-free, and ends with a snapshot.

Result on 7 Dec 2026:

- Built: the `recorder` module (the listener inside the page, the step builder, the
  recording session, saving); in `core` the journey writer, the target ladder (what the page
  offers and which targets a step gets), the page script behind `probe`, and `press` with an
  optional target; in `runner` the probe and its text report; the commands `record` and
  `probe`; fourteen scripts that play a person, under `packages/engine/e2e/drivers/`.
- Checked without a browser: type check, lint and 168 unit tests pass on Node 22 and Node 24.
- Checked in a real Chrome: `npm run e2e` now runs 21 checks, the 14 of Phase 2 and 7 new
  ones (O to U). All 21 pass on Node 24 from a clean `npm ci`, with the code as delivered.
  On Node 22 all 21 passed too; after the last two changes (B-32) the checks they touch
  were run again there. For the recorder a script plays the person through the real
  `autoexplore record` command (B-27). Each part of the exit line is covered:

  | Exit line | What the check saw |
  |---|---|
  | A person records the PayNow flow by clicking | 23 steps: one `fill` per field however many keys were pressed, the dropdown as one `select` by the value of its option, the six boxes of the one-time password as one `fill`, six screens each named with `on screen` and followed by `snapshot`. `lint` finds nothing, and it replays |
  | A text target only where no text-free one exists | No step of the PayNow recording has one. In eight more recordings 17 of 164 steps carry one, each as the last entry of a list that starts with a text-free target. No step is found by text first |
  | Passes in both languages | All nine recordings made in English replay unchanged against the sample bank in Chinese: 213 steps, none healed. A recording made in Chinese has the same targets and replays too |
  | Ends with a snapshot | Every recorded journey ends with `snapshot`, every recorded shared flow with `on screen` |
  | `probe`, laid out for a photo | 207 lines for a form page, none over 72 characters, each with a tag of its own; under 70 lines with `--only date`; the two dropdowns and the calendar opened, described and closed with Escape |

- Also checked:
  - A calendar (`pick date: tomorrow`, only the last pick counts), radio groups and a stock
    dropdown (`select` by value), a checkbox, an upload (the click that opens the file window
    is left out), a menu behind an icon button in a table row, dialogs opened, closed with
    Escape and confirmed, suggestions taken with the mouse and with the keyboard, a form sent
    with Enter, and a menu item and dropdown options chosen with the arrow keys and Enter.
  - A password typed while recording is never written: the login password becomes
    `${login.password}`, an unknown one `${recorded.new-password}` for both fields it was
    typed in, and neither is in the file, the terminal output or the run report.
  - `common/login` and `common/go-home` recorded in a workspace that had neither: `doctor`
    and the five shipped journeys pass on them.
  - `--after <journey>` copies that journey's steps and the result replays; a second
    recording under the same name keeps the first as `.bak`; four wrong uses answer 2; a
    recording in which nothing was done saves nothing.
  - The `probe` report was searched for every test id (60), every sentence (164) and every
    data value (34) of the sample bank. None is in it. `probe --manual` and the refusal to
    open a page by its address on an app that logs out were checked too.
  - The `doctor` output was searched the same way, with a login flow broken on purpose on a
    step full of the sample bank's own words. It gives the reason, the file, the line and
    the command and nothing from the page. `doctor --details` adds the rest (B-32).
  - The sample bank's home page greets the user by name. A recording made there starts with
    `on screen: Home` all the same (B-32).
- Found while building, and fixed:
  - A password typed key by key was reported as "not in the secrets file" for its first
    letters. What was typed is now decided when the typing ends (B-28).
  - Enter in a form makes the browser click the form's button. That click was recorded as a
    second step and broke the replay. It is now left out (B-29).
  - Enter on a menu item or an option produces no click at all, so the step was lost. The
    listener now hears the key (B-29).
  - The `id` of the app's root element was offered as the start of a target
    (`id=root > button[1]`). Only test ids, table rows and landmarks start a target now.
  - A step got fallbacks that said the same thing in a wider scope (`form > textbox[3]`,
    `main > textbox[3]`), which could "heal" onto another element. A step now gets at most
    one target of each family.
  - Material UI's click ripple was counted by `probe` as something that appeared, so a
    closed popup looked open (B-30).
- Not checked by a script: whether recording feels right to a person. The owner tries that
  at Checkpoint A, or first on the sample bank (`README.md`).
- Measured on the sample bank: `record` is ready to click about 5 seconds after it starts;
  a `probe` with three popups takes about 10 seconds.
- Left for later phases, as planned: `explore` (4 and 5), `guide` (7), `ui` (8), Applitools
  (9). They answer "not built yet".
- New notes for later phases:
  - Explorer (Phase 4): it writes journeys with the same writer and the same target ladder
    as the recorder (`core/yaml/write.ts`, `core/inpage/ladder.ts`, `core/selectors/ladder.ts`).
  - Applitools (Phase 9): a journey may take two snapshots of the same screen, before and
    after a dialog. The two checkpoints then need different names (B-31).
  - Not recorded yet, because none was seen on the bank's screens: double-click, right-click,
    dragging, sliders, editable areas that are not fields, and a second browser tab.

### Checkpoint A: first trial on the bank machine

The owner pulls the code and, on the real localhost app:

1. runs `doctor`, which gives the first idea of how far the bank's components are from
   standard Material UI, and shows what logs the session out;
2. records `common/login`, `common/go-home` and one journey, then replays them;
3. runs `probe --manual --popups` on a form page, a card page and a page with a date picker,
   clicking to each page by hand because a page cannot be opened by its address (D-42), and
   shares a screenshot or photo of each report.

The eight steps, with what to expect and what to send back for each, are in
`docs/HUMAN_EFFORT.md`, section 8.1.

Purpose: the bank's components are not stock Material UI (D-38), so the differences are found
and the adapters corrected before the explorer is built on top of them. Fixes from this trial
come before Phase 4. If a package cannot be installed on the bank machine, `doctor` names it
and that one is solved then.

Result, 7 Dec 2026: login, go-home, recording and replay work on the bank machine with the
installed Chrome (`use: chromium` could not start there). The probe reports showed six gaps,
listed with what was done in `docs/SITE_NOTES.md` section 6 and decision B-34: links to
another site were recorded, code boxes without maxlength and a read-only date field were
not recognised, the hidden twin of each dropdown was listed as not recognised, dropdown
headings counted as options, and `init` wrote no sample PDF. Still asked of the owner: a
probe with the Pay to cards calendar open, and what the three small header buttons are.

The fixes, 7 Dec 2026: the sample bank's code boxes and date field were made like the
bank's (no maxlength; a read-only field with a clickable calendar icon and no name that says
"date"), and a footer link that opens a new tab was added to a recording. On Node 22 in a
separate thread (D-45): `npm run check` passes (194 unit tests) and all 25 exit checks, A to
Y, pass, with S run together with O and P, whose recordings it replays.

The owner's answers then closed the open questions (B-35): the three small buttons are the
language switch on the page after logging out, and the date picker is a calendar whose days
carry no date attribute. The tool now reads each day's date from the app's React data,
an open calendar is no longer a dialog screen, clicks inside it are never steps, and ids
React makes up are never targets. The sample bank's calendar was rebuilt like the bank's.
On Node 22, by Sonnet helpers (D-45): 198 unit tests and all 25 exit checks pass.

The owner's retest on the bank machine, 8 Dec 2026, passed: `lint` warned about the old
React-made ids, a Pay to cards journey re-recorded with a date gave one `pick date` line and
replayed, `init` added the sample PDF without overwriting anything, and `probe --manual
--popups` on Pay to cards found the date field, opened the calendar (31 days, both month
arrows) and closed it with Escape. What it showed is in `docs/SITE_NOTES.md` section 6a.
Checkpoint A is closed.

### Phase 4: explorer, step 1 of 2: moving between screens (L) — done, 8 Dec 2026

How it is built: `docs/ARCHITECTURE.md`, section 7.13. Its exit is checked by four new exit
checks on the sample bank, V to Y:

| Check | What it proves |
|---|---|
| V | A full crawl with no window finds at least 95% of the screens `GROUND_TRUTH.md` lists as reachable without a form (pages by address, dialogs and menus per address), lists all 12 white pages with their address and the clicks that led there, logs in again after each, never ends the session any other way, and finishes |
| W | Nothing on the do-not-click list is clicked: Log out and a label added to the seed for the check are listed as not clicked and what is behind them is not found; the new-tab links are listed as skipped and no other tab is opened |
| X | A crawl paused with Ctrl+C and one killed outright both resume and finish with the same screens as V, and the action log shows no finished action done twice |
| Y | `--area`, `--budget` and the `total screens` limit stop or narrow the crawl and say so; four wrong uses answer 2 |
| AH | B-64: `explore --area Accounts`, whose menu item leads to the page after login, explores that page and writes journeys under `accounts/` that replay |

The test runs themselves are done in a separate thread on a smaller model (D-45).

Result so far, 7 Dec 2026:

- Built: the `explorer` module (the page script that lists what can be clicked, the
  do-not-click rules, fingerprints, the screen graph, the next-action picker, the saved
  state and action log, the crawl loop, the coverage report and the worklist); in `core` the
  strict reading of `explore.seed.yaml`; the command `explore` with `--headless`,
  `--headed`, `--resume`, `--fresh`, `--area` and `--budget`.
- Checked without a browser: type check, lint and 193 unit tests (25 of them new) pass on
  Node 22.
- Checked in a real Chrome on Node 22, with no window: checks V to Y pass.

  | Exit line | What the check saw |
  |---|---|
  | At least 95% of the screens reachable without a form | 21 of 21: 17 pages, the payee options menu, Edit payee, Delete payee? and the edit dialog of Your details, in 73 clicks and about two minutes |
  | Every white page with its route and path | 12 of 12, each with the clicks that led there; 15 fresh logins for 12 white pages; no click ended the session or left the app |
  | Nothing on the do-not-click list is clicked | Log out and an added "Save new payee" are listed as not clicked and the page behind it is not found; the three footer links that open a new tab are listed; no tab was opened |
  | A stopped crawl resumes without redoing work | Paused with Ctrl+C after 12 clicks and killed after 30, it finished with the same screens as the full crawl; 73 clicks over three sessions, none done twice |
  | Area, budget and limit | `--area "Pay & transfer"` found 13 screens, all of that area or home; `--budget 15s` stopped and said how to resume; `total screens: 6` stopped at 6; four wrong uses answered 2 |

- The first crawls showed four things, fixed before the checks were written (B-33): the
  Edit and Delete items of a menu were merged as a list, a focused button's ripple split
  the payee table in two, two tabs put different cards in the same place, and the top
  menu was found by different targets on different screens.
- Full test run in a separate thread (D-45), on a clean copy with Node 22 and Chrome 158:
  `npm run check` passes (193 tests) and 24 of the 25 exit checks passed. Check N failed on
  a stale line of Phase 2 that expected `explore` to answer "not built yet"; it now asks
  that of `guide`, and N passes again. So all 25 pass.
- The fixes from Checkpoint A are in (B-34, B-35), and the owner's retest on the bank
  machine passed on 8 Dec 2026 (see Checkpoint A above).
- **Phase 4 is done (8 Dec 2026).** The last full run, in a separate thread on a clean copy
  with Node 24.23 and Chrome 158 under xvfb: `npm ci` clean, `npm run check` passes (198
  tests), and all 25 exit checks pass (the crawl of check V: 12 of 12 white pages, 73
  clicks, none failed, 122 s). No code was changed.

Phases 4 and 5 are two build steps of one explorer, not two releases. In a form-heavy app
most screens sit behind a form, so the explorer is only useful once both steps are done.
Step 1 builds the part that moves between screens and reaches every form. Step 2 builds the
form filling that gets past them. The explorer is not handed over, and not tried on the bank
app, until Phase 5 is complete (Checkpoint B).

- Screen graph with save and resume, fingerprints, clickable-element discovery including
  React click handlers, do-not-click list, repeated-item collapse, tabs, chips, accordions,
  menus, dialogs.
- Crawl state that remembers every screen and element, coverage report, test-id worklist, list
  of pages without mock data.
- Movement by clicking only. On a white page: record it, never go back or reload, continue
  from a fresh login (D-35).
- Headless mode for the crawl (`explore --headless`).
- Links that open a new tab are never clicked and are listed in the coverage report.
- Form filling is not built in this step. Each form is reached, recorded as "needs input",
  and left for step 2.
- Exit, on the mock: at least 95% of the screens in GROUND_TRUTH that are reachable without
  filling a form are found; every white page is listed with its route and path, and the crawl
  carries on after each one without using back or reload; nothing on the do-not-click list is
  clicked; a stopped crawl resumes without redoing work.

### Phase 5: explorer, step 2 of 2: forms and journeys (XL) — done, 8 Dec 2026

How it is built: `docs/ARCHITECTURE.md`, section 7.14, and decision B-36. It is built in three
steps, each closed by its own exit checks on the sample bank before the next starts. The test
runs are done by Sonnet helpers at medium effort (D-45).

**5.1 Forms.** Data rules, the form page script, the value ladder, the filler, form actions in
the crawl, dropdown and radio variants, the coverage report's form lines.

- After picking a day, check that the calendar closed or the field changed, and fail with
  "that day may be greyed out" otherwise: the bank greys out past days by colour only and
  marks none of them disabled (`docs/SITE_NOTES.md` section 6a).
- The sample bank gains one form that no rule can pass: "Redeem a promo code" in Services,
  which takes only one code and says nothing about it. It stands for a form that needs a
  person (5.3), and makes 26 positive journeys in `GROUND_TRUTH.md`.
- The sample workspace's seed lists the card type under `try every option`: its three
  options show the same fields but have different income rules (7.6).

**5.2 Journeys.** Planning journeys from the crawl, names and folders, the signature index,
update in place and `_retired/`, the verification replay, regions that change, and
`--max-journeys`. Only forward paths; no cancel or go-back journeys (D-34).

**5.3 Help from a person** (D-39). The stuck queue (`park`), `ask` mode with the recorder's
listener, `--resolve`, and the person's values saved as rules in `data-rules.yaml`.

| Check | Step | What it proves |
|---|---|---|
| Z | 5.1 | A crawl of the sample bank with no window and `when stuck: park` passes every form `GROUND_TRUTH.md` lists, so it reaches every screen behind a form, except the promo code form, which is in the stuck queue. Purpose and bank country give two variants each, the card type three. No password is in the crawl state or the stuck queue |
| AA | 5.2 | That crawl writes journeys for at least 90% of the positive journeys in `GROUND_TRUTH.md`, a target on every step; each passed its own replay from a fresh login, and `autoexplore run` on `generated/` passes all of them. Reference numbers and times are under `ignore:` |
| AB | 5.2 | A second crawl with no change to the app changes no file. A journey a person moved to `manual/` is never touched |
| AC | 5.3 | In `ask` mode the crawl stops at the promo code form; a person (a script standing in) fills it, the crawl goes on and the rule is in `data-rules.yaml`. With nobody there and a short `ask timeout` the form is parked; `--resolve` with a person resolves it; the next crawl passes it alone |

Exit, on the mock: checks Z to AC pass, with checks A to Y still passing; `npm run check`
passes.

- **Phase 5 is done (8 Dec 2026).** `npm run check` passes (231 tests) and all 29 exit
  checks pass, A to AC, on Node 22 with Chrome 158 under xvfb. The full crawl of the sample
  bank passes 30 forms (variants included) and parks the promo code form after three
  values; it writes 27 journeys, 25 of the 26 in `GROUND_TRUTH.md` (the promo code needs a
  person), each replayed once, and `run` passes all 27. A second crawl changes no file.
  The exit checks found five gaps, fixed before this result (B-39, B-40).

### Checkpoint B: explore one area of the bank app

The owner runs the explorer on one area (suggested: Pay & transfer), reviews the journeys, the
stuck queue and the worklist. Human effort is measured here against the 5% goal. The number
of screens found in that area is compared with the owner's estimate of 300 to 400 screens for
the whole app (D-37) to set the limits for the full crawl.

The bank's do-not-click list was agreed on 8 Dec 2026 (D-47): the default one, because the
bank app runs on a mock server that keeps no change. It is in `docs/SITE_NOTES.md` section 7.

First round, 8 Dec 2026: four problems and the office proxy's pop-up, all fixed in B-42
(`docs/SITE_NOTES.md` section 6b). The owner reruns step 4 of section 8.2 with `--fresh`.

### Mocks (D-49): Part 1 (B-65) built, 30 Dec 2026; Part 2 (B-66) built, 31 Dec 2026

A page can look different depending on what its API answers. The front end team already keeps
such answers as JSON files next to its own tests. AutoExplore answers chosen calls with them,
in its own browser only (`docs/ARCHITECTURE.md`, section 18).

Part 1 uses mocks on journeys the tool already knows. All checks and the full end-to-end run
passed on 30 Dec 2026, and the owner tested it:

- `mocks.yaml` lists the mocks by name, and `autoexplore mocks` drafts it from the team's
  tests.
- `explore` tries the mocks after its crawl (`--only-mocks`: without a crawl) and writes
  `run with:` lines. A mock that leads elsewhere gets a journey of its own.
- `run` plays each journey with the app's own data first and the mocks after (`--no-mocks`
  leaves them out). `lint` checks `mocks.yaml`.
- The sample bank's Manage notifications page loads from an API file, and
  `apps/mock-bank/dev-tests/` stands in for a front end's tests.

Part 2, approved on 31 Dec 2026, explores the new buttons and screens a mock brings
(`docs/ARCHITECTURE.md`, section 18.6):

- After a mock was tried on a journey, what is new on its screens is clicked and followed, and
  only that. Each new way becomes a journey with the mock's name.
- `mocks: explore new things: no` switches it off; `explore --only-mocks --fresh` tries every
  mock again.
- Exit: on the sample bank a mock brings a button, a dialog and a result screen; `explore`
  writes their journeys and `run` passes them; a mock that brings nothing new adds nothing; the
  crawl with the app's own data is not changed in any way.

An idea, not approved to start: an explore of its own for login mocks.

### Phase 6: negative journeys (M)

- Variants per form: required field empty, invalid amount, wrong format.
- Only saved when the app visibly rejects the input; otherwise listed as a finding.
- Exit, on the mock: every validation rule listed in GROUND_TRUTH has a negative journey that
  passes; lenient fields are reported, not written as failing journeys.

### Phase 7: guided flows (S)

- Waypoint compiler, `fill form` with optional values, save to `manual/`.
- Exit: the guide in YAML_COMMANDS section 9 compiles to a journey that passes on the mock.

### Phase 8: control center (L)

- Local server and page with the sections in ARCHITECTURE 13.
- Live progress for explore and run; journey editor with validation; stuck queue screen.
- Exit: every CLI command can be started from the page; nothing works only in the page; the
  server refuses connections from other machines.

### Phase 9: Applitools (M)

**Pulled in between the phases on 10 Dec 2026 and built to the team's standard (DECISIONS B-46): one
batch per journey, one test per snapshot, key, server and proxy from the environment or a
`.env`, Kerberos from `vendor/`. On the bank laptop on 10 Dec 2026 one recorded journey
uploaded its snapshots (classic, Playground, through the office proxy with Kerberos) and a
second run matched all 6. What is left for this phase: the quota (Q-10), and the last part of
the exit below, a deliberate style change being flagged.** The first bullet's "one test per journey, batch per run" is
replaced by B-46.

- Visual provider using the Ultrafast Grid by default, with classic as a setting (D-41). One
  test per journey, batch per run, ignore regions from the `ignore:` lines of `snapshot`
  steps, server URL and proxy. Results are collected at the end of the run.
- Visual differences listed separately; they do not fail a journey (D-32).
- Needs from the owner before this phase: the Applitools server URL and proxy details, and
  confirmation that the existing tests use the Ultrafast Grid (Q-09); and the checkpoint
  quota (Q-10). The owner will provide these later.
- Exit: needs the owner's key and network, so it is proven on the bank machine: one journey
  uploads its snapshots, a second run matches, a deliberate style change is flagged.

### Checkpoint C: full run on the bank app

Whole-app explore, full replay with Applitools, timing measured.

### Phase 10: scale and CI readiness (M)

- Tune for 2,000 journeys: run time, memory, report size, flaky-step triage.
- JUnit output, packaging notes for an offline install. (Headless mode and the shared login
  already exist from Phase 2.)
- Exit: a full sequential run completes unattended and resumes after an interruption.

## Suggested order of first journeys on the mock

This is not the scope of the tool. It is only the first handful of hand-written journeys used
to prove the runner in Phase 2. The real app has far more journeys than the owner's photos
show (the target is 1,500 to 2,000), and the explorer does not need them listed in advance:
finding them by clicking through the app is its job.

1. Login (shared flow)
2. PayNow to a mobile number
3. Transfer to my own account (date picker)
4. Contribute to SRS
5. Change password (negative: mismatch)
6. Manage notifications (radios, selects, accordion)

## Not in this plan

Parallel runs; a CI pipeline; browsers other than Chromium; phone-sized layouts; checks on API
calls; resetting mock data; automatic extraction of shared sub-flows; local pixel comparison
without Applitools; journeys for cancel and go-back paths; links that open a new tab; runs in
a second language; anything that uses AI.

## Time a full run will take (estimate, to be measured)

First measurement, Phase 2, sample bank only: 4 to 8 seconds per journey with a shared login,
so the sample bank's speed would put 2,000 journeys at 3 to 4 hours. The real app loads real
bundles and will be slower; the estimate below stays until it is measured there.

Sequential replay of 2,000 journeys at 15 to 30 seconds each is roughly 8 to 16 hours when
every journey logs in. Reusing one login across the run (D-36) removes the login from most
journeys and should shorten this; by how much is measured at Checkpoint C. A first full exploration with
verification is likely more than a day of machine time, and can be paused and resumed. Day to
day, people would run one area, one tag, or only the last failures.
