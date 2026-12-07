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
| The app's own loading spinner, if it has one the tool does not recognise | `autoexplore.config.yaml`, `busy indicators` | found with `probe` |
| Applitools key, server address, proxy, quota, and whether the team uses the Ultrafast Grid | `secrets.local.yaml` and `autoexplore.config.yaml` | needed only before the Applitools phase |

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

## 4. While the explorer is crawling

The only thing the explorer asks of a person during a crawl is help with a form it cannot
pass by its own rules, for example a field that accepts only one special value.

| Mode | When to use it | What the person does |
|---|---|---|
| `ask` | Someone is at the laptop | The explorer stops at the form and alerts the person. The person fills the form once in the browser window and presses its main button. If nobody answers within 5 minutes, the form is parked |
| `park` | Overnight or headless crawls | Nothing during the crawl. Afterwards the person opens the stuck queue in the control center, presses Resolve on each form, and fills it once |

What the person fills in is saved as a rule, so the same form is never asked about again, in
this crawl or any later one.

The explorer does not need help for anything else. It skips white pages, external links and
new-tab links by itself and lists them in the coverage report.

## 5. After a crawl: what to review

| Item | Where | What the person does | Why |
|---|---|---|---|
| Pages without mock data | Coverage report | Decide whether mock data should be added for them. That work is outside this tool | Those pages have no journeys |
| Tab and dropdown decisions | Coverage report | Skim the list. If a decision is wrong, name that dropdown under `try every option` or `pick one at random` in the seed and crawl that area again | Controls how many journeys are written |
| Stuck forms still parked | Stuck queue | Resolve them (section 4) | Journeys behind those forms are missing until then |
| Unverified journeys | `journeys/generated/_unverified/` and the coverage report | Read the reason. Re-record the ones that matter, or leave them | They failed their own check run, so they are kept out of the main set |
| Fields that accept bad input | Coverage report, findings | Tell the developers if the mock should have rejected the input | No negative journey is written for a field that accepts everything |
| Elements that need a test id | `reports/testid-worklist.md` | Give the list to the developers | Each test id added makes journeys more stable |
| A sample of the journeys | `journeys/generated/` | Open a few and check they read sensibly. Reword names freely | The files are meant to be read and edited by people |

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
| A value in one journey should be different | Open the journey file and change the value after `with:` | a text editor, then `autoexplore lint` |

## 8. While the tool is being built: what is expected from the owner

| Point in the plan | What the owner does | What the owner sends back |
|---|---|---|
| Phase 0, now | Reviews the plan documents and says when they are approved | Approval, or comments |
| Phases 1 to 3 (done) | Nothing is required. The tool is built and tested against the sample bank. Optional: try it on the laptop, as described in the `README.md` of the `AutoExplore` folder. Start the sample bank (`npm install` once, then `npm run mock`), replay the five sample journeys (`npx autoexplore run --all` in `workspaces/mock-bank`), record one of your own (`npx autoexplore record --name trial/my-first-journey`) and look at a `probe` report (`npx autoexplore probe --manual --popups`) | Only if something looks wrong or unlike the real app: a note of what |
| Checkpoint A, first trial on the bank machine. **This is the next step, and it is the owner's** | The eight steps of section 8.1: installs the tool; runs `doctor`; records the login, the way home and one journey and replays it; runs `probe --manual --popups` on a form page, a card page and a page with a date picker. About one to two hours | A photo or screenshot of the `doctor` output and of each `probe` report; whether the replay passed; a note of anything that failed or looked wrong |
| Phases 4 and 5 | Nothing | |
| Checkpoint B, one area of the bank app | Runs the explorer on one area; helps with stuck forms; reviews the reports as in section 5 | How many forms needed help, how long it took, and anything that looked wrong |
| Before Phase 9 | Provides the Applitools details listed in 3.1 | Server address, proxy, quota, and whether the existing tests use the Ultrafast Grid |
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
| 2 | Create the workspace for the bank app | `npx autoexplore init workspaces/my-bank`, then `cd workspaces/my-bank` | A folder with starter files, among them a starter login flow that is only a guess. `secrets.local.yaml` is listed in `.gitignore` | Nothing |
| 3 | Fill in the details | Edit `autoexplore.config.yaml` (base URL, login page, home page) and `secrets.local.yaml` (the login of the mock user) | Section 3.1 lists each value | Nothing. Never send the secrets file |
| 4 | Check the setup | `npx autoexplore doctor` | Ticks and crosses. Check 6 (login) may well have a cross, because the starter login flow is a guess: step 5 replaces it. It then says only the reason, the file, the line and the command. Check 9 is skipped | A photo of the whole output |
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
