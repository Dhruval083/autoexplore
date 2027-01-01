# What the tool needs from a person

Status: planned. This page describes the human side of AutoExplore: what a person has to do,
what details a person has to provide, and when. It is written for the people who will use the
tool, including non-developers. All times on this page are estimates. They are measured for
real at Checkpoint B (see PLAN.md) and this page is corrected then.

## 1. The short version

The tool is built so that a person helps a little at the start, a little when the explorer
gets stuck, and then only reads reports.

| When | What a person does | How often | Rough time (estimate) |
|---|---|---|---|
| Before the first crawl | Fill in a few settings, record the login once, check the starting hints | Once per app | 1 to 2 hours |
| Only if you use mocks | Point the config at the front end's e2e folder, run `autoexplore mocks`, read and correct `mocks.yaml` | Once per app, again when the front end's tests change | 15 to 30 minutes the first time |
| While the explorer crawls | Fill in a form by hand when the explorer cannot get past it | Once per stuck form, never twice for the same form | 1 to 3 minutes per form |
| After a crawl | Read the coverage report, pass the test-id list to the developers, spot-check some journeys | After each crawl | 30 to 60 minutes |
| Regression runs | Start the run, read the report, decide what each failure means | Each run | 10 minutes plus the time to look at failures |
| When the app changes | Re-explore one area, or re-record one journey, or rename one target | When needed | Minutes per change |

## 2. What a person never has to do

- Write code.
- Write or look up selectors by hand. The explorer and the recorder write every `target:` line.
- List the journeys in advance. Finding them is the explorer's job.
- Prepare the sample bank or its answer key. Both are built as part of this project.
- Log in between journeys. The runner manages the login by itself.
- Watch a long run. A crawl or a run can be left alone, paused, and resumed later.
- Tell the tool which tabs or dropdown options are real variants. It works that out by
  comparing screens, and shows its decisions so a person can overrule one.

## 3. Before the first crawl: one-time setup

### 3.1 Details only a person can give

| Detail | Where it goes | Example |
|---|---|---|
| Address of the app | `autoexplore.config.yaml`, `base url` | `http://localhost:3000` |
| Login page and home page | `autoexplore.config.yaml` | `/auth/` and `/accountsDashboard` |
| Username and password for the mock login | `secrets.local.yaml` (never committed) | the static test user |
| The one-time password that localhost accepts | `explore.seed.yaml`, `otp` | `123456` |
| Where to start exploring | `explore.seed.yaml`, `entry points` | Accounts, Pay & transfer, Wealth, Services |
| What must never be clicked | `explore.seed.yaml`, `do not click` | Log out |
| Dropdowns that are only lists of data | `explore.seed.yaml`, `pick one at random` | From, To, Payee, Pay from |
| One sample file for upload fields | `fixtures/sample-upload.pdf` | any small PDF |
| Where the front end's own tests are (only for mocks) | `autoexplore.config.yaml`, `mocks: e2e folder` | `../front-end/e2e` |
| The app's own loading spinner, if it has one the tool does not recognise | `autoexplore.config.yaml`, `busy indicators` | found with `probe` |
| Applitools key, server address and proxy, and the application name of each area | `.env` next to the config (never committed) and `autoexplore.config.yaml`, `applitools` | see 3.3 |

`autoexplore init` creates all of these files with sensible defaults, so most lines only need
checking, not writing.

### 3.2 The steps

| # | Step | Command | What the person does |
|---|---|---|---|
| 1 | Create the workspace | `autoexplore init my-bank` | Nothing else |
| 2 | Fill in the details from 3.1 | edit three small files | Type the values |
| 3 | Check the setup | `autoexplore doctor` | Read the ticks and crosses; fix what has a cross |
| 4 | Record the login | `autoexplore record --flow common/login` | Log in once by hand in the window that opens |
| 5 | Record the way home | `autoexplore record --flow common/go-home --after common/login` | Click the home item of the top menu once |
| 6 | Start the first crawl | `autoexplore explore --when-stuck ask` | See section 4 |

### 3.3 Switching on Applitools (once per laptop)

Only `autoexplore run` uploads. Names follow the team's standard (ARCHITECTURE 12).

| # | Step | What the person does |
|---|---|---|
| 1 | The Kerberos file (bank laptop only) | Copy the team's prebuilt `kerberos-…-darwin-arm64.tgz` into a folder named `vendor` at the top of the AutoExplore folder. Only this one of the team's two files is needed. Git ignores the folder. Nothing to run: the tool unpacks it when a run needs it, also after an `npm install`. If macOS says "kerberos.node" Not Opened, run the two `xattr` commands `doctor` prints (B-47) |
| 2 | Key, server and proxy | Copy the `.env.example` that `init` wrote to `.env` and fill it in (B-51): `.env` next to `autoexplore.config.yaml` with `APPLITOOLS_API_KEY=…` (or keep the key in `~/.netrc` as `machine applitools.playground login playground password …`), `APPLITOOLS_SERVER_URL=…` (the bank's Applitools host, as in the team's `.env`), `HTTPS_PROXY=…` and `APPLITOOLS_PROXY_AUTH=negotiate`. Values already set in the terminal win |
| 3 | The config | In `autoexplore.config.yaml`: `applitools: enabled: yes`, and under `app names` one line per area, such as `Pay & transfer: payOrTransfer`. Without that line the area's folder name is used (`payAndTransfer`). `team: playground` for now. To follow the team's naming standard, also `branch`, `batch name` (one batch for the run, such as `[Country]_[ProjectCode]_[BuildNo]`; with `batch split: area`, one per area, B-60) and `tags` (`Key: Value` lines), B-53. `browsers` lists the 9 desktop sizes and 3 devices `init` wrote; shorten it for a quicker run (B-54) |
| 4 | Check | `autoexplore doctor`: check 12 shows where the key came from and whether the connection works |
| 5 | Try one journey | `autoexplore run <one journey file>`, then again: the first run saves the baselines, the second compares with them. The report's "Visual differences" section links to each test |

### 3.4 Switching on mocks (only if you want them)

Mocks check a page with other answers, such as an empty list or an error. The steps in full
are in `CLI_COMMANDS.md`, section 3.13.

| # | Step | What the person does |
|---|---|---|
| 1 | The folder | Write the front end's e2e folder under `mocks: e2e folder` in the config |
| 2 | The draft | Run `autoexplore mocks` |
| 3 | Review | Read `mocks.yaml`: rename, correct, or switch a mock off with `skip: yes`. Read `reports/mocks-not-drafted.md`; write a mock by hand only for a case that matters (save its answer as a JSON file in the front end's folder) |
| 4 | Try them | `autoexplore explore --only-mocks`, or a normal `explore` |

Clicking what is new with a mock, such as a button "Resume alerts", needs nothing from a
person: `explore` does it and writes the journeys. Error popups under a mock are not clicked.
Those journeys take pictures only from the new button on. The first `explore` after the update
that brought this (B-66) tries the mocks you already have once more, so it takes longer.

## 4. While the explorer is crawling

The only thing the explorer asks of a person during a crawl is help with a form it cannot
pass by its own rules, for example a field that accepts only one special value.

| Mode | When to use it | What the person does |
|---|---|---|
| `ask` | Someone is at the laptop | The explorer stops at the form and alerts the person. The person fills the form once in the browser window and presses its main button. If nobody answers within 5 minutes, the form is parked |
| `park` | Overnight or headless crawls | Nothing during the crawl. Afterwards the person runs `autoexplore explore --resolve` (until the control center of Phase 8 gives it a page): the window goes to each parked form in turn, and the person fills it once |

What the person fills in is saved as a rule, so the same form is never asked about again, in
this crawl or any later one.

The explorer does not need help for anything else. It skips white pages, error screens
(B-49), external links and new-tab links by itself and lists them in the coverage report.

## 5. After a crawl: what to review

| Item | Where | What the person does | Why |
|---|---|---|---|
| Error screens (white pages included) | Coverage report, "Error screens" | Each row names the word that matched. A normal page listed by mistake: take that word out of `error words` in `explore.seed.yaml` (or write a longer one, such as "Unable to retrieve") and crawl that area again. A real error, often missing mock data: decide whether the mock should get it. That work is outside this tool | The crawl does not go into an error screen. Journeys that end on one wait in `journeys/generated/_errors/`, which `run` skips |
| Tab and dropdown decisions | Coverage report | Skim the list. If a decision is wrong, name that dropdown under `try every option` or `pick one at random` in the seed and crawl that area again | Controls how many journeys are written |
| Stuck forms still parked | Stuck queue | Resolve them (section 4) | Journeys behind those forms are missing until then |
| Unverified journeys | `journeys/generated/_unverified/` and the coverage report | Read the reason. Re-record the ones that matter, or leave them | They failed their own check run, so they are kept out of the main set |
| Fields that accept bad input | Coverage report, findings | Tell the developers if the mock should have rejected the input | No negative journey is written for a field that accepts everything |
| Elements that need a test id | `reports/testid-worklist.md` | Give the list to the developers | Each test id added makes journeys more stable |
| A sample of the journeys | `journeys/generated/` | Open a few and check they read sensibly. Reword names freely | The files are meant to be read and edited by people |
| Mocks (only if you use them) | Coverage report, "Mocks"; journeys named `-with-<mock>` | Read why a mock is not used and correct it in `mocks.yaml`. Check that each `-with-` journey ends where you expect. Look at the journeys of new buttons too (`-with-<mock>-<button>`): to keep a change, copy the file to `journeys/manual/`. To leave a mock out, give it `skip: yes`; to stop the clicking of new things, set `mocks: explore new things: no` | A mock no journey uses checks nothing |

## 6. Regression runs: reading the report

Starting a run is one command (`autoexplore run --all --headless`) or one button in the
control center. The work for a person is in reading the result.

| The report says | What it means | What the person does |
|---|---|---|
| Passed | The journey still works | Nothing |
| Failed, with a reason and a screenshot | A step could not be done | Look at the screenshot. If the app is broken, report the bug. If the app changed on purpose, update the journey (section 7) |
| Healed | The step passed, but only through a fallback target | Nothing urgent. Tidy up when convenient, usually with `retarget` |
| Healed by text | The element was found only by its visible text | Ask the developers for a test id on that element |
| Blank page | A page in the journey came up white | Check whether its mock data was removed |
| Mock not used | The steps passed, but the app never made the mock's call | Take the mock out of the journey's `run with:` line, correct the address pattern, or run `explore --only-mocks` |
| Visual difference | The steps passed but a picture differs from the saved one | Open it in Applitools. Accept the new look, or report a bug. The journey still counts as passed |
| Shared flow failed | Login or go-home did not work | Fix that first; record the flow again if the login page changed |

## 7. When the app changes

| What changed | What the person does | Command |
|---|---|---|
| A test id was renamed | Rename it in all journeys at once | `autoexplore retarget --from testid=old --to testid=new` |
| A screen or a flow in one area changed | Crawl that area again; generated journeys are updated in place | `autoexplore explore --area "Pay & transfer"` |
| One journey needs redoing by hand | Record it again under the same name; the manual one then wins | `autoexplore record --name <path>` |
| A new feature was added | Crawl again; new journeys are added, old ones kept | `autoexplore explore` |
| The login page changed | Record the login again | `autoexplore record --flow common/login` |
| The front end's tests or mock files changed | Draft the new mocks, review them, try them | `autoexplore mocks`, then `autoexplore explore --only-mocks` |
| A value in one journey should be different | Open the journey file and change the value after `with:` | a text editor, then `autoexplore lint` |

## 8. While the tool is being built: what is expected from the owner

| Point in the plan | What the owner does | What the owner sends back |
|---|---|---|
| Phase 0, now | Reviews the plan documents and says when they are approved | Approval, or comments |
| Phases 1 to 3 (done) | Nothing is required. The tool is built and tested against the sample bank. Optional: try it on the laptop, as described in the `README.md` of the `AutoExplore` folder. Start the sample bank (`npm install` once, then `npm run mock`), replay the five sample journeys (`npx autoexplore run --all` in `workspaces/mock-bank`), record one of your own (`npx autoexplore record --name trial/my-first-journey`) and look at a `probe` report (`npx autoexplore probe --manual --popups`) | Only if something looks wrong or unlike the real app: a note of what |
| Checkpoint A, first trial on the bank machine. **This is the next step, and it is the owner's** | The eight steps of section 8.1: installs the tool; runs `doctor`; records the login, the way home and one journey and replays it; runs `probe --manual --popups` on a form page, a card page and a page with a date picker. About one to two hours | A photo or screenshot of the `doctor` output and of each `probe` report; whether the replay passed; a note of anything that failed or looked wrong |
| Phases 4 and 5 | Nothing | |
| Checkpoint B, one area of the bank app | The seven steps of section 8.2: runs the explorer on one area, helps with the forms it cannot pass, replays the journeys it wrote, and reviews the reports as in section 5. About two to three hours, most of it waiting | The numbers line the crawl prints at the end, the replay totals, and anything that looked wrong, in words |
| Applitools, pulled in between the phases on 10 Dec 2026 (DECISIONS B-46) | Done on 10 Dec 2026: the steps of 3.3 on the bank laptop; the second run of a recorded journey matched all 6 checks | |
| Checkpoint C, whole app | Runs the full crawl and a full regression run, which can be left unattended | Run time, number of journeys, and the reports |
| When the initial code is done | Says where the code should be pushed on GitHub | Repository name |

Nothing that leaves the bank machine contains page text or account data: `doctor` output and
`probe` reports describe structure only. (`doctor --details` is for your own screen, see 8.1.)

### 8.1 Checkpoint A, step by step

Why it comes now: the bank's components are not stock Material UI (D-38). The recorder, the
runner and `probe` work on the sample bank, which imitates what the photos showed. Whether
they work on the real components can only be seen on the real app. What this trial finds is
corrected before the explorer is built on top of it.

Where: on the machine where the bank app runs on `localhost:3000`. The code is in the
`AutoExplore` folder on the laptop. If the bank app runs on another machine, the code has to
get there first; say so, and say where to push it on GitHub if that is the way.

| # | What you do | Command | What to expect | What to send back |
|---|---|---|---|---|
| 1 | Install, once | `npm install` in the `AutoExplore` folder | A few minutes. Nothing is downloaded but npm packages: the tool uses the Chrome that is installed | If it fails: a photo of the error. It names the package that could not be installed |
| 2 | Create the workspace for the bank app | `npx autoexplore init workspaces/my-bank`, then `cd workspaces/my-bank` | A folder with starter files, among them the owner's login flow and way home (B-54). `secrets.local.yaml` is listed in `.gitignore` | Nothing |
| 3 | Fill in the details | Edit `autoexplore.config.yaml` (base URL, login page, home page) and `secrets.local.yaml` (the login of the mock user) | Section 3.1 lists each value | Nothing. Never send the secrets file |
| 4 | Check the setup | `npx autoexplore doctor` | Ticks and crosses. Check 6 (login) has a cross until `secrets.local.yaml` holds the real login, or if the login page differs from the owner's (B-54): step 5 then records it again. It then says only the reason, the file, the line and the command. Check 9 is skipped | A photo of the whole output |
| 5 | Record the login and the way home | `npx autoexplore record --flow common/login`, then `npx autoexplore record --flow common/go-home --after common/login` | A Chrome window on the login page. Log in by hand, wait for the home page, press Enter in the terminal. Second command: the window opens logged in; click the home item of the top menu, press Enter. The starter files are kept beside the new ones with `.bak` added | Whether both were saved, in words |
| 6 | Check again | `npx autoexplore doctor` | Check 6 now has a tick. Check 7 says whether React and Material UI were found and what share of elements has a test id. Check 9 shows which of reload, back and a typed address log the session out. If check 6 still has a cross, `npx autoexplore doctor --details` shows you why | A photo of the whole output of `doctor`, never of `doctor --details` |
| 7 | Record one short journey and replay it | `npx autoexplore record --name trial/first`, then `npx autoexplore run journeys/manual/trial/first.yaml` | Pick a journey with a form: a dropdown, a date and a confirm step if possible. Each step shows in the terminal as you click | Passed or failed. If it failed: the failure reason and the kind of element it failed on (for example "the date picker"), in words |
| 8 | Describe three pages | `npx autoexplore probe --manual --popups`, three times: on a form page, on a page with cards, on a page with a date picker | Click to the page, press Enter. A text file under `reports/probe/` | A photo of each report: the SUMMARY part and the POPUPS part, plus the entries of anything that misbehaved in step 7 |

What is safe to send and what is not:

- `doctor` output and `probe` reports hold no page text, no values, no test ids, no names.
  They are made to be sent. Look at a report before you send it all the same.
- `doctor --details` is the exception. It adds lines that start with `detail:`, which quote
  the failing step and the page. It is there for you to read. Do not send it.
- The terminal output of `record` and `run`, the journey files and the run report show the
  names of buttons and fields as the page shows them, and what was typed (passwords
  excepted). Do not photograph those. Say in words what happened.
- If something in the browser looks wrong, describe it. No screenshot of the app is needed.

If a step does not work, stop there and send what you have. One failing step is a result,
not a problem with the trial.

### 8.2 Checkpoint B, step by step

Why it comes now: the explorer now fills forms, writes journeys and asks for help on the
sample bank. Whether its form rules hold on the bank's own forms, and how much a person has
to help, can only be seen on the real app. What this trial finds is corrected before the
whole app is crawled at Checkpoint C.

Where: as in 8.1, on the machine where the bank app runs on `localhost:3000`, in the
workspace made at Checkpoint A (`workspaces/my-bank`). The new copy of the code leaves that
workspace as it is: your login, way home, secrets and recorded journeys stay. The bank app
runs on a mock server that keeps no change, so the explorer may press every button that
saves, confirms or deletes (D-47).

Stay near the machine for the first half hour, then look in from time to time: the terminal
rings when a form needs you.

| # | What you do | Command | What to expect | What to send back |
|---|---|---|---|---|
| 1 | Update the packages, once | `npm install` in the `AutoExplore` folder | A minute or two | If it fails: a photo of the error |
| 2 | Check the seed | Open `workspaces/my-bank/explore.seed.yaml`. `entry points` lists the top menu items, written as the menu shows them. Under `pick one at random`, add the dropdowns that only list your data, such as From, To and Payee. `otp` can stay as it is: localhost accepts any digits (`docs/SITE_NOTES.md`) | Section 3.1 lists each value. Lines you leave out get the defaults | Nothing |
| 3 | Check the setup | `cd workspaces/my-bank`, then `npx autoexplore doctor` | The same ticks as at the end of Checkpoint A | A photo only if something now has a cross |
| 4 | Crawl one area | `npx autoexplore explore --area "Pay & transfer" --budget 2h`, with the area written as it is in `entry points` | A Chrome window logs in and works through the area by itself, filling forms with made-up values. When a form needs you, the terminal rings and names it: the window logs in again, goes back to the form and fills what it can. Fix what is wrong and press the form's main button; the crawl goes on by itself, and what you typed is saved as a rule. Nobody there for 5 minutes: the form is parked and the crawl goes on. At the end it replays each new journey once and writes them to `journeys/generated/`. Ctrl+C pauses; `--resume` continues; a crawl that reached its budget also continues with `--resume` | The line that starts "In numbers": it holds only counts. How many times the terminal rang, and how long the whole step took |
| 5 | Fill the parked forms | Only if the last lines say forms are in the stuck queue: `npx autoexplore explore --resolve`, then step 4's command again with `--fresh` added | The window logs in, goes to each parked form in turn, fills what it can and waits for you, as in step 4. Press the main button; it moves to the next form by itself and ends by itself after the last one, so there is nothing to stop. Ctrl+C stops early and keeps your answers. The new crawl then passes those forms by your rules and writes their journeys | The new "In numbers" line |
| 6 | Replay what it wrote | `npx autoexplore run journeys/generated --headless` | Each journey runs alone, from a login | The totals line: passed, failed, healed |
| 7 | Review | Read `reports/coverage.md`, `reports/stuck.md`, `reports/testid-worklist.md` and a few files in `journeys/generated/`, as in section 5 | | In words: anything that looked wrong, any screen you know is in the area but is not in the coverage report, and any file that reads badly |

What is safe to send and what is not:

- The "In numbers" line and the totals line of `run` hold counts only. They are made to be
  sent.
- The coverage report, the stuck queue, the worklist, the journey files and the terminal
  output of `explore` show the app's own text: screen names, labels and the values typed.
  They are for you. Do not photograph them; say in words what you saw.
- `data-rules.yaml` now holds what you typed for parked forms. A password is written there
  only as its `${...}` name. Keep the file in the workspace; do not send it.

If a step does not work, stop there and send what you have. A crawl that ends early or a
form that nobody can pass is a result, not a problem with the trial.

## 9. How the "about 5% human help" goal is measured

The goal is that a person has to help with about 5% of the work and the tool does the rest.
It is measured at Checkpoint B with two numbers:

1. Forms that needed a person, divided by all forms the explorer met.
2. Journeys a person had to record by hand, divided by all journeys in the set.

Expect the first number to be higher than 5% on the very first crawl of an area, because
every difficult form is new. It should fall on later crawls, since each answer is saved as a
rule and reused. This is an expectation, not a measured result. If the numbers stay high, the
form rules are improved before the whole app is crawled.

## 10. Skills a person needs

- Run a command in a terminal, or press a button in the control center.
- Change a value in a small text file, keeping the two-space indentation.
- Read a report and a screenshot and judge whether the app or the journey is wrong.

No knowledge of Playwright, selectors or programming is needed to use the tool.
