# AutoExplore

A local, AI-free tool that crawls a React + Material UI web app running on localhost, writes
human-readable YAML journeys, and replays them later as regression tests.
First target: a retail internet-banking app on `http://localhost:3000` backed by mock data.

**Status: BUILDING. Phases 1 (project skeleton and sample bank), 2 (core and runner) and 3
(recorder and probe) are done. Phase 4 (the explorer, step 1: moving between screens) is
done and its exit checks V to Y pass. Checkpoint A, the owner's first trial on the bank
machine, has reported (D-44); its gaps are fixed and tested (B-34, B-35,
`docs/SITE_NOTES.md` section 6), including the bank's date picker, whose days carry no date
attribute. The owner's retest on the bank machine passed on 8 Dec 2026, which closes
Checkpoint A. The bank app runs on a mock server that keeps no change, so its do-not-click
list is the default one (D-47, `docs/SITE_NOTES.md` section 7). Phase 4 is done: its last
full run, on Node 24, passed every check on 8 Dec 2026. Phase 5 (forms, journeys and help
from a person; `docs/ARCHITECTURE.md` 7.14, B-36 to B-40) is done: all 29 exit checks, A to
AC, passed on 8 Dec 2026. Checkpoint B, the owner's crawl of one area of the bank app
(`docs/HUMAN_EFFORT.md`, section 8.2), is under way: its first round found four problems and
the office proxy's password pop-up, fixed in B-42 (`docs/SITE_NOTES.md` section 6b); its second
round stopped on the home page because the bank draws its top menu late, fixed in B-43; the
owner reruns step 4 with `--fresh`, with B-45 (a dropdown list left open) also fixed. **On
10 Dec 2026 the owner pulled part of Phase 9 (Applitools, to the team's standard,
`docs/OPEN_QUESTIONS.md` Q-18 to Q-31) in between the phases. It is built (DECISIONS B-46 to
B-48) and worked on the bank laptop on 10 Dec 2026: `doctor` green through the office proxy
with Kerberos, a recorded journey uploaded in classic mode to Playground, and its second run
matched all 6 checks. Still open for Phase 9's exit: a deliberate style change being flagged,
and the quota (Q-10). Back at Checkpoint B, the owner's rerun of step 4 (10 Dec) found error
screens the crawl kept going back to (B-49: recorded once, not explored, their journeys in
`journeys/generated/_errors/`) and asked for names without "-happy" (B-50). On 11 Dec 2026
the owner asked that `init` write their own defaults and a sample `.env` (B-51) and that the
README be rewritten in their order for first-time users. The same day the owner saw journeys
that went back from the review screen and never confirmed: B-52 cuts ways back out of
journeys, takes every journey through a form on to the end of its flow, and snapshots each
filled form. Then the owner asked for the Applitools batch name and tags as settings (B-53), and for phones and tablets in `browsers`, with `init` writing their browser list and their login and way home (B-54). On 14 Dec 2026 the owner met a terms page whose Accept turns on only after a box is scrolled to its end: B-55 adds `scroll to the bottom`, written by the recorder and the explorer. The same day the owner's "billing organisation" field (a dropdown that opens a dialog with a search box and groups) failed on replay, because the press that opened the dialog was never written: B-56 makes `select` pick in such a dialog (`search:`), and the recorder writes one `select` for it. On 16 Dec 2026 the owner asked for reports in git without their pictures: B-57 changes the `.gitignore` that `init` writes. The same day two of the owner's journeys shared a title, and so their Applitools baselines: B-58 names a new journey with no form after the first screen it opens, keeps titles unique, and warns about shared titles. The owner then asked for a run's Applitools batches to be split by application: B-59 adds `batch per application`. On 18 Dec 2026 the owner asked for a batch per area instead: B-60 turns that setting into `batch split: no, area or application`. The same day the owner met a page whose Continue turns on only after three documents were opened, each title a link with no address that opens a PDF in a new tab: B-61 counts such links as links (record, replay, explore), notes a tab closed by replay on its step, keeps it open while recording, and lets explore open the documents before Continue; the sample bank has such a page under Wealth. The same day `doctor` failed when the bank's login page loaded slowly: B-62 makes "The app answers" wait up to `first visit to an area` and ask twice, and tries the login once more, with that longer wait, when it stopped before the password was typed. The owner fixed the Services page that explore left after one tile by raising `settle quiet time` and using `busy indicators`, and asked for no other wait. The same evening explore on the bank's bonds page clicked the first tab's cards but never the tabs, which sit above the page's `<main>`: B-63 makes explore read the page's own part around `<main>` and counts the chosen tab in a state, and the sample bank gets a Bond portfolio page built that way. On 30 Dec 2026 `explore --area "Accounts"` on the bank stopped after one click, because the page after login is the Accounts page and an area crawl left the home page alone: B-64 makes the home page the area's start page when the area's menu item leads there, with its journeys under `accounts/`. After those, the owner reruns step 4 again, then steps 5 to 7, then Phase 6. The "back and continue" observation
that was on hold is this case (B-52). On 30 Dec 2026 mocks, Part 1 of D-49, were built (B-65:
`autoexplore mocks`, `mocks.yaml`, `run with:`; `docs/ARCHITECTURE.md` 18); the owner tested it
and on 31 Dec approved Part 2 (B-66, exploring what a mock brings, 18.6), which is built and
waits for the owner's test.** Push nothing to GitHub until the owner asks.** The owner approved the plan on 7 Dec
2026 after reviewing every document.
`docs/PLAN.md` shows the current phase. Do not start a phase before the one before it meets
its exit checks.
The owner's review answers of 7 Dec 2026 are recorded in `docs/DECISIONS.md` as D-25 to D-43.
Choices made while building are recorded there as B-01 onward.

What exists today: the sample bank ("Demo Bank") with its answer key; the engine's `core`,
`runner`, `recorder`, `explorer` (it maps the app by clicking, fills forms by the data rules,
writes the positive journeys it found to `journeys/generated/`, and asks a person about a
form the rules cannot pass), `report`, `visual` (local screenshots), `mocks` and `cli` modules;
the commands `autoexplore init`, `doctor`, `run`, `lint`, `retarget`, `commands`, `report`,
`record`, `probe`, `explore` (with `--when-stuck ask` and `--resolve`) and `mocks`; and the sample
workspace with five hand-written journeys. The modules `guide` and `server` are still empty.

## Read these before doing anything

| File | What it holds | Read it when |
|---|---|---|
| `docs/ARCHITECTURE.md` | Components, folder layout, how the explorer, runner and recorder work | Always, by section: see "Which part of ARCHITECTURE.md to read" below |
| `docs/YAML_COMMANDS.md` | The journey language: every command, target syntax, file types | Touching journeys, runner, recorder |
| `docs/CLI_COMMANDS.md` | Every terminal command in detail: options, inputs, outputs, examples, headless mode | Touching the CLI or control center, or explaining usage |
| `docs/PLAN.md` | Phases, exit criteria, current phase | Picking up work |
| `docs/DECISIONS.md` | What was decided, by whom, and why. Proposed items still need the owner | Before changing a design choice |
| `docs/SITE_NOTES.md` | What we know about the target app: routes, components, DOM facts | Building the mock app or adapters |
| `docs/OPEN_QUESTIONS.md` | Risks and unanswered questions, each with the default we assume | Before assuming anything |
| `docs/HUMAN_EFFORT.md` | What a person has to do and provide, and when: setup, stuck forms, reviews, checkpoints | Explaining usage, or changing anything that asks more or less of a person |
| `apps/mock-bank/README.md` | How to run the sample bank, its login, what it imitates, how to add a screen | Running or changing the sample bank |
| `packages/engine/README.md` | The engine's modules and folders, what is built, how to add a journey command | Touching the engine |
| `workspaces/mock-bank/README.md` | The sample workspace: its files, its five journeys and what each one shows | Writing journeys, or setting up a workspace for another app |
| `apps/mock-bank/GROUND_TRUTH.md` | Generated answer key: every screen, journey and rule of the sample bank | Building or measuring the explorer, writing journeys for the sample bank |

### Which part of ARCHITECTURE.md to read

`docs/ARCHITECTURE.md` is long (about 120 KB), so it is read by section (D-48).

1. Everyone reads sections 1, 2 and 4: the goal, the parts and who may import whom, and the
   folders. They are short.
2. Then read every section listed for the work, whole, not only a search result from it:

   | The work touches | Read sections |
   |---|---|
   | Finding elements, targets, component adapters, waiting, blank pages, page scripts (`src/core/`) | 6 |
   | Journey files and their commands, `lint`, `retarget` (`src/core/yaml/`, `src/core/commands/`) | 6, 8 and 14, and `docs/YAML_COMMANDS.md` |
   | Config, seed, data rules, secrets, workspaces and what `init` writes (`src/core/config/`) | 5, 15 and 17 |
   | The explorer: crawling, forms, generated journeys, error screens, the coverage report (`src/explorer/`) | 6, 7 and 11 |
   | The runner, pause and resume (`src/runner/`) | 6, 8 and 17 |
   | Mocks: `mocks.yaml`, `run with:`, `autoexplore mocks`, trying mocks (`src/mocks/`, `src/explorer/mocks/`) | 5, 8, 15, 17 and 18, and 7.11, 7.13 and 7.14 for the explorer's part |
   | The recorder (`src/recorder/`) | 6, 9 and 17, and 7.14: the crawl uses the recorder's listener when it asks a person |
   | `probe` and `doctor` | 6, 14 and 17 |
   | Guided flows (`src/guide/`) | 7 and 10 |
   | The report of a run (`src/report/`) | 8, 11 and 17 |
   | Snapshots and Applitools (`src/visual/`) | 12 and 17 |
   | The control center (`src/server/`, `apps/control-center/`) | 13 and 14 |
   | Commands and their options (`src/cli/`) | 14 |
   | Libraries and their versions | 3 |
   | Running in CI | 14.1 and 16 |
   | A test or an exit check | the sections of the part it tests |
   | The sample bank (`apps/mock-bank/`) | none more: its README and `GROUND_TRUTH.md` |

3. When a section points to another section, read that one too.
4. **Read the whole file** when the change crosses several parts (for example a change in
   `src/core/` that the explorer, the runner and the recorder all use), or when it is not
   clear which section is the right one. When in doubt, read it all.

`grep -nE '^#{2,3} ' docs/ARCHITECTURE.md` lists every section with its line number. When a
section is added, renamed or renumbered, update this table in the same change.

## Hard rules

1. **No AI.** No LLM, no ML model, no cloud or local inference, anywhere in the tool. Every
   decision is a deterministic rule. Randomness uses a seeded generator.
2. **Fully local.** The tool talks only to the localhost app. The single exception is the
   Applitools upload, which is opt-in, runner-only, and approved by the owner. In the default
   Ultrafast Grid mode that upload is a DOM snapshot of the page, not only a picture (D-41).
3. **Visible text is the last resort for finding an element.** The app is multilingual. Targets
   use, in order: test id, then `id` or `name`, then other stable attributes, then role plus
   structure, and only when none of those works, visible text (`text=...`). A text target works
   only in the language it was recorded in, so it is always reported and listed first in the
   test-id worklist. Placeholder, `aria-label` and `title` are never used. Screen fingerprints
   never contain text.
4. **Journeys are YAML for people.** No JSON in anything a person edits. A non-technical person
   must be able to read a journey top to bottom and change a value or a step.
5. **Every journey replays alone.** Each starts with `use: common/login`, which means "make
   sure I am logged in". No journey depends on another journey having run first. Within one
   run the runner keeps one login for many journeys and logs in again after a failure or a
   white page (D-36).
6. **One journey at a time.** Never run journeys in parallel. Keep the code able to add
   parallel runs later, but do not build it now.
7. **`journeys/manual/` belongs to people.** No tool overwrites or deletes anything in it. A manual
   file with the same relative path as a generated file wins.
8. **The runner never imports the explorer.** Runner, recorder and explorer share `core` only.
9. **The explorer only places `snapshot` steps.** Screenshots and Applitools uploads happen only
   in the runner, and never on a blank page.
10. **Never touch the real bank site.** Only its public login page was viewed, once, to learn the
    DOM. Never sign in to it, never automate it. The mock app uses neutral "Demo Bank" branding.
11. **No secrets in git.** Passwords live in `secrets.local.yaml`; the Applitools key, server
    and proxy in environment variables, a workspace `.env` or `~/.netrc` (B-46). All are
    git-ignored and never logged. `vendor/` (the bank's prebuilt `kerberos` file, whose name
    carries the bank's name) is git-ignored too, never copied anywhere and never listed. They are masked in every report, and a
    trace is never recorded while a secret is typed (B-14). The one committed secrets file is
    the sample bank's, whose login is public (B-10).
12. **Every step carries its own target.** `click: Next` is followed by
    `target: testid=paynow-next`. There is no shared file of targets per screen. The name
    after the command is only a label for people (D-25).
13. **After login, move only by clicking.** Never use browser back, reload or a typed address:
    on the bank app that logs the session out. On a white page, record it and start a fresh
    login (D-35).
14. **Push to GitHub only when the owner asks.** The repository is
    `github.com/Dhruval083/autoexplore`, branch `main`. Phase 3 was pushed there on 7 Dec 2026
    at the owner's request (D-46). Never commit secrets, `node_modules/`, `reports/` or
    `.autoexplore/` (`.gitignore` covers them).

## Working agreement (owner's standing instructions)

- Think step by step. If something is unclear, ask the owner instead of guessing.
- Docs first. When a decision changes, update the matching file in `docs/` before the code.
- Follow the folder structure in `docs/ARCHITECTURE.md`. New code goes where that file says.
- Record every new design choice in `docs/DECISIONS.md` with its reason.
- Keep these files current so any new chat or agent can pick up the work cold.
- Be clear about what is expected from a person. Whenever a change asks more or less of a
  person, update `docs/HUMAN_EFFORT.md` (owner's request, 7 Dec 2026).

## Vocabulary

| Word | Meaning |
|---|---|
| Journey | One YAML file: one path from login to an end screen, with checks |
| Shared flow | A reusable YAML file such as login, pulled in with `use:` |
| Screen | One page or dialog of the app, identified by a text-free fingerprint |
| Element | A thing on a screen (button, field, card). Its name in a journey is a label for people |
| Target | The expression that finds an element, such as `testid=amount-input`, written on every step. Text-free except for the last-resort `text=` form |
| Healed | A step that passed on a fallback target because its first target no longer matched. Always reported |
| Found by text | A step whose first or only target is `text=`. "Healed by text" is a step that fell back to a `text=` target. Both are reported and top the test-id worklist |
| Blocked | A journey that could not run because a shared flow it uses (usually the login) failed. Three in a row stop the run |
| Settle | The automatic wait after every action, until the page is ready. No fixed sleeps |
| Fresh login | Closing the browser context and logging in again. Used at the start of a run, after a failure and after a white page |
| Adapter | The small piece of code that knows how to operate one kind of component, such as a dropdown, a date picker or the OTP boxes. "Tuning" an adapter means adjusting it to the bank's own version of that component |
| Workspace | The folder for one target app: config, seed, journeys, guides, reports |
| Seed | The small file of up-front human help: entry points, do-not-click list, limits |
| Stuck queue | Forms the explorer could not pass, waiting for a person to show the way once. In `ask` mode the explorer stops and asks at that moment; in `park` mode it queues the form and continues |
| Guide | A short list of waypoints that the tool expands into a full journey |

## Layout (details in ARCHITECTURE.md)

```
AutoExplore/
  CLAUDE.md  README.md  package.json  eslint.config.js  vitest.config.ts  tsconfig.base.json
  docs/
  packages/engine/        core, runner, explorer, recorder, guide, report, visual, cli, server
                          (core, runner, recorder, report, visual and cli are built; the rest
                          are empty. boundaries.config.js says who may import whom)
    bin/autoexplore.js    what `npx autoexplore` starts
    src/<module>/         the code, one folder per module
    test/                 unit tests, no browser (npm test)
    e2e/                  the exit checks that need a browser, their fixture journeys, and
                          drivers/: scripts that play the person for the recorder's checks
  apps/mock-bank/         sample React + MUI bank used for development (built, Phase 1)
  apps/control-center/    local web page over the CLI (placeholder until Phase 8)
  workspaces/mock-bank/   config, seed, shared flows and five journeys for the sample app (Phase 2)
```

## Commands that work today

Run from the `AutoExplore` folder. Node 24 LTS is the target; Node 22.12 or newer also works.

```
npm install            once, and again after package.json changes
npm run mock           start the sample bank on http://localhost:3000 (login: demo.user / Demo@1234)
npm run check          type check + lint + unit tests
npm run e2e            the exit checks of Phases 2 to 5 in a real Chrome, about an hour and a
                       half. Starts its own sample bank on port 3210, in English and then Chinese.
                       `npm run e2e -- K L` runs only the checks with those letters (A to N the
                       runner, O to U the recorder and probe, V to Y the crawl, Z to AC forms,
                       journeys and help from a person; S replays what O and P recorded; Z to AB
                       read the crawl of V when they run in the same command). Stop any `vite preview` of the sample bank first: Vite
                       allows one preview per project. `npm run mock` (the dev server) is fine
npm run e2e:habits     small apps that behave like the bank app at Checkpoints A and B, one check per
                       fix (B-44): last page after login, remembered tab, list headings, late code
                       dialog, requests to other sites, a top menu of tabs drawn late in a header
                       with no main part, code boxes, date fields, calendars, parking, the value
                       ladder, doctor's hints, a dropdown list left open over a form, and the
                       Applitools upload with a stand-in for Applitools (B-46), and error
                       screens (B-49); a few minutes. Ports 3292 to 3307, so it can run
                       beside `npm run e2e`
npm run mock:e2e       browser check of the sample bank, in English and Chinese (uses installed Chrome)
npm run ground-truth   rebuild apps/mock-bank/GROUND_TRUTH.md after changing a screen, flow or rule
npm run mock:build     production build of the sample bank
```

The tool itself, from a workspace folder such as `workspaces/mock-bank` (the sample bank must
be running in another terminal):

```
npx autoexplore doctor                 check the setup and that login works (safe to pass on)
npx autoexplore doctor --details       the same with the full reasons (quotes the page: not for sharing)
npx autoexplore lint                   check the journey files, no browser
npx autoexplore run --all              replay every journey (add --headless for no window)
npx autoexplore run <file or folder>   replay one journey or one folder
npx autoexplore run --failed           replay what did not pass last time
npx autoexplore run --resume           continue a run that was paused (Ctrl+C) or interrupted
npx autoexplore report                 open the result page of the last run
npx autoexplore retarget --from <target> --to <target> [--dry-run]
npx autoexplore commands [--write]     list the journey commands, or regenerate their help page
npx autoexplore init <folder>          starter files for a new app
npx autoexplore record --name <path>   you click in the browser, it writes journeys/manual/<path>.yaml
npx autoexplore record --flow common/login            record the login flow, from the login page
npx autoexplore probe --manual         you click to a page and press Enter; it writes how the page
                                       is built to reports/probe/, with no page text or values
npx autoexplore probe --after <journey> [--popups] [--only <kind>]
npx autoexplore explore [--headless]   crawl the app by clicking and write journeys/generated/,
                                       reports/coverage.md and reports/testid-worklist.md
npx autoexplore explore --resume       continue a crawl that was paused (Ctrl+C), stopped or killed
npx autoexplore explore --area "Pay & transfer" --budget 30m
npx autoexplore mocks [folder...]      draft mocks.yaml from the front end's tests; only adds
npx autoexplore explore --only-mocks   no crawl: try the mocks on the journeys that are there
```

`VITE_DEFAULT_LANGUAGE=zh npm run mock` starts the sample bank in Chinese.

## Rules for changing the engine

- A new journey command is one file in `packages/engine/src/core/commands/` plus one line in
  `registry.ts`. Then run `npx autoexplore commands --write`: the tables in
  `docs/YAML_COMMANDS.md` are generated, and a unit test fails when they are stale.
- Anything that reads the page runs inside the page scripts: `src/core/inpage/script.ts`
  (kinds, finding, page state), `ladder.ts` (targets and labels) and `probe.ts` (structure
  for `probe`), and the recorder's listener `src/recorder/inpage.ts`. Each must stay
  self-contained (no imports other than types), and what it returns for a report must be free
  of page text. Never write a `\uXXXX` escape in these files or in a regular expression:
  write the character, or build it with `String.fromCharCode`.
- A change to what `probe` writes must keep exit check T green: it searches the report for
  every test id, sentence and data value of the sample bank.
- `doctor` output is passed on as a photo too. A new line in it may hold only what cannot
  come from the page: a reason from the fixed list, a file, a line, a command, a count, a
  config value. Anything else (a message, a target, a step as written, a test id) goes
  behind `--details` with the `detail:` mark. Exit check J searches the output the same way
  (DECISIONS B-32).
- The recorder names the config's home page "Home" and its login page "Login". Do not go
  back to naming them by their heading: a home page greets the person by name.
- A change to the recorder is checked by the driver scripts in `packages/engine/e2e/drivers/`
  (exit checks O to U). Add a driver when a new kind of component is handled.
- Messages for people name the file and the line, and say how to fix the problem.
- After changing the engine run `npm run check`, then the letters of `npm run e2e` that the
  change touches. Before calling a phase done, run all of `npm run e2e`.
- After changing the sample bank run `npm run ground-truth`, `npm run check` and
  `npm run mock:e2e`.

## Where the code lives and how it gets there

- The owner's copy is the `AutoExplore` folder on the owner's laptop. A second copy sits in
  the project's shared files under `AutoExplore/`.
- Code is written and tested in a cloud container, then the source is copied to both places.
  `node_modules/` and `dist/` are never copied: the laptop runs its own `npm install`. Nor
  are `vendor/` and any `.env`: they exist only on the laptop. `.env.example` is not a `.env`:
  it holds placeholders only, is committed and is copied like any other source file (B-51).
- Never run `npm install` inside the laptop folder from a Linux sandbox: it would put Linux
  builds of native packages into a macOS folder.
- The laptop folder is a git clone of `github.com/Dhruval083/autoexplore` (hard rule 14). A
  copy to the laptop never touches `.git/`, and the checksum comparison leaves `.git/` out.
  Committing and pushing happen only when the owner asks.
- How the copy to the laptop works now (7 Dec 2026): first copy the source to the project
  files and verify it there. Then compare per-file md5 lists of the project files and the
  laptop folder (same exclusions on both sides, plus `workspaces/my-bank/`, the owner's own
  workspace, which is never copied into or read). Copy the changed and new files with
  `device_commit_files`, naming each by `stagedPath` under `/mnt/project-files/AutoExplore/`.
  A file that already exists on the laptop is refused until it has been read: stage it first
  with `device_stage_files` and commit it with the `mtimeMs` that returns as
  `expectedMtimeMs` (never `force`). Then compare one combined checksum of the source file
  list on both sides. A Haiku helper does all of this (D-45).

## Every fix keeps its own check (owner's rule, 10 Dec 2026)

Keep this for the whole project; the owner should never have to repeat it.

- Every bug fixed gets a check that fails without the fix: a unit test, an exit check, or an
  `e2e:habits` check built like the bank app. It names its DECISIONS entry (B-xx).
- Before any copy to the laptop: `npm run check` and `npm run e2e:habits` pass (Sonnet).
  These take minutes. Then the copy goes to the laptop at once.
- The full `npm run e2e` (about an hour and a half) runs after the copy, in a separate test
  thread (see below). When it finds something, it is fixed, checked the same way and copied
  again, with a short note to the owner on what changed.

## Which model does what (owner's rule, D-45)

Keep this for the whole project; the owner should never have to repeat it.

- **Opus 5.6, high effort**: planning, architecture, design, writing code and debugging. The
  coordinator runs on Opus 5.6 too. Opus runs no tests, type checks or lint itself.
- **Sonnet 5.6, medium effort**: every test run: `npm run check` (type check, lint, unit
  tests), `npm run e2e`, and crawls of the sample bank that confirm a result. Sonnet also
  checks written code, and updates the docs and the tests.
- **Haiku 5.5, medium effort**: copying files (to the project files or the laptop), pushes to
  GitHub, and other small chores.
- Hand work out with the Agent tool (`model: sonnet` or `model: haiku`, `effort: medium`),
  telling the helper exactly what to do. A helper that runs tests changes no code. For a full
  run on a clean machine, ask for a **separate thread** instead: send the coordinator a message
  (`message_coordinator`) that asks for a test thread on Sonnet at medium effort and says
  exactly what to run. That thread has its own machine, so the message must include these
  steps:
  1. Copy the source from the project's shared files, `/mnt/project-files/AutoExplore/`, to
     a local folder (the shared folder is a network mount; never install or run there).
  2. Node 24 (`node -v`; install Node 24 LTS if it is older than 22.12), then `npm ci`.
  3. A browser: Google Chrome if it is installed, otherwise `npx playwright install
     chromium` and `browser: use: chromium` in a copy of the workspace config. On Linux
     without a screen, run the e2e checks under `xvfb-run -a` (install `xvfb` if missing).
  4. `npm run check`, then `npm run e2e -- <letters>` or all of `npm run e2e`.
  5. Report back: the last lines of each, every failed check with its message, and the
     Node and Chrome versions. Change no code.
- Copying to the laptop: hand it to a Haiku helper (the Agent tool with `model: haiku`
  and `effort: medium`). How the copy works is under "Where the code lives".

## Commands that are planned and not built yet

```
autoexplore guide       expand a waypoint file into a journey               (Phase 7)
autoexplore ui          start the control center                            (Phase 8)
```

Until then each of them answers "not built yet" and ends with code 2. Full detail for every
command, built or planned, is in `docs/CLI_COMMANDS.md`.

Every command that opens a browser (`explore`, `run`, `guide`, `probe`, `doctor`) takes
`--headless` (no browser window) or `--headed`. The default comes from `show window` in the
config. `record` always shows the window. Links with `target="_blank"` are skipped for now.

## Facts about the bank app and machine (owner, 7 Dec 2026)

- Node 24 LTS or newer is installed. The tool targets Node 24.
- About 300 to 400 screens. The owner's photos show only a few of them.
- Its components are not stock Material UI. Expect to correct adapters after `doctor` and
  `probe` are run there. The owner shares `probe` output as a screenshot or photo.
- Explore and run in English only for now. The language toggle is before login.
- Cancel and go-back paths are not journeys for now.
- A visual difference never fails a journey; it is listed separately.
- Maestro was an earlier experiment by the owner. Ignore it.
