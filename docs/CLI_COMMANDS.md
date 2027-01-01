# Command guide

Status: `init`, `doctor`, `run`, `lint`, `retarget`, `commands`, `report` (Phase 2), `record`
and `probe` (Phase 3), `explore` (Phases 4 and 5; what a mock brings: B-66) and `mocks` (B-65) are built and work as
described here. `guide` and `ui` are planned: this file describes how they will behave, and
until their phase arrives they answer "not built yet" and end with code 2. Option names of the
planned commands may change slightly during the build; this file is updated when they do.

**How to type the command.** From the `AutoExplore` folder, after `npm install`, the command is
`npx autoexplore ...`. The examples below leave the `npx` out. A command works on the workspace
folder you are in, so go there first (`cd workspaces/mock-bank`), or name it with
`--workspace workspaces/mock-bank`.

This guide covers the commands typed in a terminal (`autoexplore ...`). The words used inside
journey files (`click`, `fill`, `snapshot`) are in `YAML_COMMANDS.md`. Every command here can
also be started from the control center page. What a person has to do around these commands,
and when, is in `HUMAN_EFFORT.md`.

## 1. All commands at a glance

| Command | In one line | Opens a browser | Changes files |
|---|---|---|---|
| `init` | Creates the folder and starter files for a new app | no | yes, new workspace |
| `doctor` | Checks that everything is set up and login works | yes | no |
| `probe` | Describes how one page is built, without its text | yes | one report file |
| `explore` | Crawls the app by itself and writes journeys, then tries the mocks | yes | generated journeys, reports |
| `mocks` | Drafts `mocks.yaml` from the front end's own tests | no | `mocks.yaml`, one report file |
| `run` | Replays journeys and reports pass or fail | yes | a run report |
| `record` | You click, it writes the journey | yes, always visible | one manual journey |
| `guide` | Turns a short waypoint list into a full journey | yes | one manual journey |
| `lint` | Checks journey files for mistakes | no | no |
| `retarget` | Changes one target in every journey, after a test id was renamed | no | journeys that use that target |
| `commands` | Shows the list of words allowed in journey files | no | optional, the help page |
| `report` | Opens the latest report | no | no |
| `ui` | Starts the control center page | no (see 3.11) | no |

Built today: every command in the table except `guide` and `ui`.

## 2. Options that work on every command

| Option | Meaning |
|---|---|
| `--workspace <folder>` | Which app's workspace to use. Default: the folder you are in |
| `--headless` | Run the browser with no window on screen |
| `--headed` | Show the browser window |
| `--help` | Show the options of that command |

**Exit codes.** Every command ends with a number that a script can read.

| Code | Meaning |
|---|---|
| 0 | Done, and nothing is wrong |
| 1 | It worked, and found something: a journey failed, was blocked or was not run, `lint` found an error, or `explore` could not log in to start its crawl or to try mocks |
| 2 | The setup is wrong: no workspace here, a mistake in the config, an option that does not exist, nothing to run, `doctor` found a problem, or the command is not built yet |
| 130 | A run or a crawl was paused or stopped before its end (Ctrl+C). Continue it with `--resume`. When `explore` was trying mocks, run `explore --only-mocks` instead |

### Headless mode

Headless means the browser works in the background with no window. It suits long unattended
jobs: it does not take over the screen, and it is usually a little faster.

| Command | `--headless` available | Notes |
|---|---|---|
| `explore` | yes | Good for long crawls |
| `run` | yes | Good for full regression runs |
| `guide` | yes | |
| `probe` | yes | Not with `--manual`, which shows the window because you click in it |
| `doctor` | yes | |
| `record` | no | Always shows the window, because you click in it |
| Stuck-queue "Resolve" | no | Same reason |
| `init`, `mocks`, `lint`, `retarget`, `commands`, `report` | not needed | They never open a browser |

- If you give neither flag, the command follows `show window: yes` or `no` in
  `autoexplore.config.yaml`.
- The page has the same fixed size in both modes (`window size` in the config), so
  screenshots and Applitools snapshots are identical either way.
- Pause, resume, reports and failure screenshots work the same in both modes.
- In the control center, a "Show browser" switch does the same job.

## 3. Each command in detail

### 3.1 `autoexplore init`

**What it does.** Creates a workspace: the folder that holds everything for one app.

**When you use it.** Once per app, at the very start.

```
autoexplore init my-bank
```

**It creates:**

| File or folder | What you do with it |
|---|---|
| `autoexplore.config.yaml` | Set the base URL (`http://localhost:3000`), login page (`/`), home page (`/accountsDashboard`). Applitools draws in 12 browsers and devices, 15 at once (B-54) |
| `explore.seed.yaml` | Entry points (Accounts, Pay & transfer, Wealth, Services), things never to click such as Log out, dropdowns, limits, error words |
| `data-rules.yaml` | Starter rules for sample values (amount, mobile number, email), and a commented example of a rule for one screen |
| `secrets.local.yaml` | Replace `YOUR_USERNAME` and `YOUR_PASSWORD` with the login. Never committed to git |
| `.env.example` | The sample `.env` for Applitools: key, server, proxy (B-51). Copy it to `.env` and fill it in. A line left at its sample value is skipped |
| `journeys/common/login.yaml` | The owner's login (B-54): open `/`, the login screen at `/auth`, username and password by test id, log in, the one-time password dialog, Submit, the home screen. Record it again with `record` if `doctor` says it fails |
| `journeys/common/go-home.yaml` | The click that leads back to the home screen (`testid=navbar-link-accounts`, B-54). Record it again with `record` if it fails |
| `journeys/generated/`, `journeys/manual/`, `guides/`, `reports/`, `fixtures/` | Empty folders. `fixtures/` is where the sample file for uploads goes |
| `fixtures/sample-upload.pdf` | A one-page PDF for the seed's `upload file` |
| `.gitignore` | Keeps `secrets.local.yaml`, `.env` and the tool's own state out of git. Reports go to git without their `pictures/`, `failures/` and `traces/` (B-57). The Applitools key, server and proxy go in the environment or in a `.env` next to the config (ARCHITECTURE 12) |

With no folder name it sets up the folder you are in. A file that is already there is never
overwritten: it is listed as "kept", so `init` is safe to run twice.

### 3.2 `autoexplore doctor`

**What it does.** A health check. It tests each thing the tool needs and tells you what to
fix. It changes nothing.

**When you use it.** After `init`, after moving to a new machine, and whenever something
behaves oddly.

```
autoexplore doctor
autoexplore doctor --headless
autoexplore doctor --details
```

| Option | Meaning |
|---|---|
| `--details` | Also prints the full reason of a failed check: the message, the targets that were tried, the step as written. These lines start with `detail:` and can show text from the page, so this output is for the person at the machine and is not passed on |

**It checks, in order:**

1. Node.js is version 24 or newer.
2. Every package the tool needs is installed. If one is missing or was blocked, it is named.
3. A browser is available: the bundled Chromium, or the installed Chrome.
4. The workspace files exist and are valid. A login value in `secrets.local.yaml` that is
   still the sample `YOUR_...` value is a problem: the check names the key, never a value
   (B-51).
5. The app answers at the base URL. It waits up to `first visit to an area` for the
   login page, because the first request after the app starts can be slow. When there is
   no answer or a server error and time is left, it asks once more after 2 s, and says so
   (B-62).
6. The login flow works and reaches the home page, and `common/go-home` leads back to it.
   When the flow stops before it types the password (a field not there yet, a blank page,
   a page that never went quiet), the login page was probably still loading: it tries once
   more, and in that try every step waits up to `first visit to an area`. It says when the
   login passed only on the second try. A flow that stops after the password is typed is
   not tried again, so a wrong password never counts twice against the account (B-62).
7. The page is React and Material UI, how many elements have a test id, and how many test
   ids are empty or used twice (a count; `--details` lists them).
8. Components: which kinds the tool recognises on the login and home pages (buttons, cards,
   dropdowns, date fields and so on), and how many clickable things it could not classify.
   This is the first idea of how far the bank's own components are from standard Material
   UI. `probe` gives the detail.
9. What ends the session: in a session of its own it tries a reload, the back button and a
   typed address, once each, and reports which of them log out. The result tells you how to
   set `back and reload log out` in the config.
10. Whether the fingerprint and "security guard" scripts are loaded, for information only.
11. The upload sample file exists.
12. Applitools, only if it is switched on in the config: the SDK is installed; the key was
    found, and where (the environment, `.env` or `~/.netrc`; never the key); which `.env`
    lines were skipped because they still hold the sample value of `.env.example`; whether the
    server and the proxy come from the environment (never the addresses); for a Kerberos
    proxy login, whether `kerberos` loads or will be unpacked from `vendor/` (and that the
    laptop is an Apple Silicon Mac); then a connection check through the same path the
    uploads take. The check makes no test and no batch in Applitools.

**Output.** A list with a tick or a cross per check, and one line on how to fix each cross.
It ends with code 0 when no check found a problem, and 2 otherwise.

The output is made to be photographed and passed on, so nothing in it comes from the page:
no visible text, no test ids, no names, no account data. A flow that fails is reported as

```
✗ 6. Login
     The login flow failed. Reason: Element not found.
     Failing step: journeys/common/login.yaml, line 12, command "click".
```

The reason is one of the fixed list in `docs/ARCHITECTURE.md`, section 8. A flow file with
mistakes is reported with the lines they are on, and `autoexplore lint` says what they are.
To read everything on your own screen, add `--details`. Do not pass that output on.

Checks that cannot be made are marked "Not checked" with the reason, for example every page
check when the app does not answer. Check 9 logs in three more times, once for each of the
three things it tries, so a full `doctor` takes about half a minute.

### 3.3 `autoexplore probe`

**What it does.** Describes how one page is built and saves that as a small text file. It
writes no visible text, no typed values and no account data.

**When you use it.** On the bank machine, when a component does not behave (for example the
date picker does not open). The report shows how the bank's version of that component differs
from standard Material UI, so its handling can be corrected.

```
autoexplore probe --after pay-and-transfer/paynow/mobile-happy
autoexplore probe --manual
autoexplore probe --after pay-and-transfer/own-account/open-form --popups --only date
autoexplore probe /payNow
```

On the bank app a page cannot be opened by its address, because typing an address logs the
session out. Use `--after` or `--manual` there. The `<route>` form is for other apps, and the
command refuses it while `back and reload log out: yes` is set in the config.

| Option | Meaning |
|---|---|
| `--after <journey>` | Replay this journey by clicking, then describe the page it ends on. Can run with `--headless`. The name is the journey's path without `.yaml`, as in `run` reports, or a file path |
| `--manual` | Open a visible browser and log in. You click your way to the page you want, then press Enter in the terminal, and that page is described. Needs no journey |
| `<route>` | Log in, then open the page by its address. Only for apps that do not log out when an address is typed (see `doctor`, check 9). Not for the bank app |
| `--popups` | Also open each dropdown, autocomplete and date picker once, describe the popup, and close it with Escape. Nothing is chosen or submitted. At most four of each kind are opened, and none after one that did not close |
| `--only <kind>` | Describe only one kind of component, such as `date` or `select`. Keeps the report short |
| `--own-classes` | Also list the app's own class names. Without it only `Mui*` class names are listed and the others are counted |
| `--out <file>` | Where to save. Default: `reports/probe/<page>.txt`, named after the page's address: `/payNow` gives `payNow.txt`. `-dialog` is added when a dialog is open, and the kind when `--only` is given (`payNow-date.txt`). A report of the same name is replaced |

**What is in the report.**

| Part | Lines | Holds |
|---|---|---|
| Top | | The page's address (path only), how it was reached, the date, the browser |
| Summary | `S1`, `S2`, ... | Fits one screen: React and Material UI found or not, how many elements a person can use and what share has a test id, how many of each kind, how many are clickable only through a click handler or a pointer cursor, how many field-like things the tool does not recognise, and one verdict for each kind of component that needs special handling |
| Elements | `E1`, `E2`, ... | One entry for each way an element is built: kind, how many, which sort of target it would get (test id, id, name, attribute, position), tag, role, class names, attributes, and up to three elements around it (`inside:`). A date field also shows its calendar button. Elements built the same way share one entry |
| Not recognised | `U1`, `U2`, ... | Things that look like a field or a control and got no kind, with the elements around them. For a list or grid, also how its items are built (`holds, x31: div role=option`), up to two shapes, and how many react to clicks (B-34). Left out with `--only` |
| Popups | `P1`, `P2`, ... | Only with `--popups`: the part of the page that appeared, the way down to its content, the element repeated most often inside it (an option, a day) and how many of those react to clicks, what the tool's own handling found (`tool found 31 days`), and whether Escape closed it |

Every line is at most 72 characters and starts with a tag of its own, so a line can be
pointed at in a photo: `E3` is the first line of the third entry, `E3a` and `E3b` are the
lines under it. An attribute is written `name=value` when it is one of the state attributes
below and holds a technical word (`aria-expanded=false`), and `name:shape` otherwise
(`data-timestamp:digits(13)`).

A short example, the date field of the sample bank with `--only date --popups`:

```
E1     date x1 | target: position (1) | enabled: 1 of 1
E1a    input .MuiInputBase-input .MuiOutlinedInput-input
E1b      .MuiInputBase-inputSizeSmall .MuiInputBase-inputAdornedEnd
E1c      .Mui-readOnly .MuiInputBase-readOnly
E1d    attrs: readonly:empty type=text value:text(23)
E1e    inside: div .MuiInputBase-root .MuiOutlinedInput-root
...
E1k    checks: calendar button: found (1), typing allowed: no (1)

P1     date 1 of 1 | opened | tool found 31 days, 26 can be picked, next
P1a      month button: yes, previous: yes
P1b    new part 1: div role=presentation .MuiPopover-root .MuiModal-root
...
P1g    most repeated inside, x26: button role=gridcell
P1h      .MuiButtonBase-root +1 own class
P1i    attrs: aria-selected=true data-timestamp:digits(13) tabindex=0
P1k    closed with Escape: yes
```

**What is never in the report.** Visible text. Typed values. Test ids, names and ids
themselves (the report says only that an element has one). The value of any attribute, with
one exception: a fixed list of state attributes, and only when the value is a technical word
such as `true`, `listbox` or `text`. The list is `role`, `type`, `aria-expanded`,
`aria-haspopup`, `aria-selected`, `aria-checked`, `aria-pressed`, `aria-disabled`,
`aria-invalid`, `aria-readonly`, `aria-required`, `aria-hidden`, `aria-modal`, `aria-busy`,
`aria-autocomplete`, `inputmode`, `autocomplete`, `readonly`, `disabled`, `required` and
`tabindex`. For every other attribute only the shape of the value is written, such as
`digits(13)` or `text(8)`. The page's address is written as its path, and a part of the path
that looks like a record number is replaced by its shape.

The tool's own check of this (exit check T) probes a page of the sample bank and looks in
the report for every test id, every sentence and every data value the sample bank has. None
may be in it.

**About `--own-classes`.** Class names are chosen by developers and are not page content, and
the bank's own class names are the clearest sign of how its components are built. They are
left out unless you ask for them, so that you decide. Look at the file before sharing it.

**Output.** One text file, plus the summary on screen. Exit code 0 when the report was
written, 1 when the page could not be reached, 2 for a wrong use, 130 after Ctrl+C.

**Sharing it.** The owner shares this report as a screenshot or a photo. It is laid out for
that: the summary comes first and fits one screen, lines are short and numbered, and `--only`
limits it to the component that misbehaves.

### 3.4 `autoexplore explore`

**What it does.** The automatic crawl. It logs in, clicks through the app, fills forms using
the data rules, and writes one journey file for every path it completes.

**When you use it.** The first time, to generate the journeys. Later, after the app has
changed, to pick up new screens and update existing journeys.

**Built so far (Phases 4 and 5).** The crawl moves between screens by clicking, maps the
app (screens, dialogs, white pages), and fills and passes forms by the data rules. When it
finishes, or stops at a limit or its budget, it writes the journeys it found to
`journeys/generated/`, replaying each new or changed one once from a fresh login first
(`verify new journeys` in the seed). It writes the coverage report, the test-id worklist and
`reports/stuck.md`. A crawl that stops because the login failed writes no journeys yet,
because their replays need the login too: what it found is saved, and `--resume` goes on
from there and writes them at the end. Every option below works.

**When a form cannot be passed.** With `--when-stuck ask` the terminal rings and says which
form needs you. The browser logs in again, goes back to the form and fills what the rules
give. You fix what is wrong in the browser window and press the form's main button. Once the
page moves on, the crawl goes on by itself, and each value you typed or picked is saved as a
rule for that screen in `data-rules.yaml`, so the next crawl passes the form alone. A
password is saved only as its `${...}` name, and only if it is in a secrets file. If you do
not answer within `ask timeout` (5 minutes by default), the form is parked in the stuck
queue. After a parked form the crawl goes home by clicking, and logs in again only if that
fails.

`--resolve` later goes through the stuck queue the same way: it logs in, goes to the first
parked form by clicking and fills what it can, then waits for you. Fix what is wrong and press
the main button; it saves your values as rules and goes to the next form by itself. You do
not need to do anything to stop it: it ends by itself after the last form. A form you leave
alone for `ask timeout` stays parked and it moves on. Ctrl+C stops it early and keeps the
answers so far; `--resolve` again goes on with the rest.

```
autoexplore explore
autoexplore explore --headless
autoexplore explore --area "Pay & transfer" --budget 2h
autoexplore explore --resume
autoexplore explore --when-stuck ask
autoexplore explore --resolve
autoexplore explore --only-mocks
autoexplore explore --only-mocks --fresh
autoexplore explore --no-mocks
```

| Option | Meaning |
|---|---|
| `--area <name>` | Crawl only one top-level area, such as `Pay & transfer` |
| `--budget <time>` | Stop by itself after this long, for example `2h` or `45m`. It can be resumed |
| `--max-journeys <n>` | Stop the crawl once this many journeys can be written, then write them |
| `--resume` | Continue a crawl that was paused, stopped or interrupted |
| `--fresh` | Forget the saved crawl state and start over. Never touches `journeys/manual/`. With `--only-mocks`: forget what was tried, and try every mock again |
| `--when-stuck ask` | When a form cannot be passed, stop there, alert you, and wait for you to fill it once. If you do not answer in time (5 minutes by default), the form is parked and the crawl goes on |
| `--when-stuck park` | Put such forms straight into the stuck queue and continue. Always used with `--headless` |
| `--resolve` | Go through the stuck queue in a visible window: for each parked form, click to it and wait for you to fill it once. What you type is saved as a rule, so the next crawl passes it alone. It ends by itself after the last form. Give it alone, without `--headless` or other crawl options; it writes no journeys |
| `--only-mocks` | No crawl. Only try mocks on the journeys that are there: what is new or changed, and what failed or was not called the last time. See "Mocks" below |
| `--no-mocks` | Crawl and write the journeys, and leave mocks out |

**It reads:** config, seed, data rules, `journeys/common/login.yaml`,
`journeys/common/go-home.yaml`, and the saved crawl state if there is one.

**Mocks.** A mock is another answer for a chosen API call, such as "no cards" or an error.
The mocks are listed by name in `mocks.yaml` (section 3.13). The crawl itself always uses the
app's own mock server, with no call answered by the tool. When the journeys are written,
`explore` tries the mocks on the journeys that make their call, each after a fresh login.

- When every step still works with the mock, the journey gets it in its `run with:` line.
- When the mock leads somewhere else, a journey of its own is written next to the first,
  `<name>-with-<mock>.yaml`. It ends on the screen the mock leads to, such as an error dialog.
- The same happens when a button has other words with the mock, such as "Block card" that is
  now "Unblock card": the journey of its own stops before that button, and its title is the
  name of the screen it ends on (B-66).
- A mock that no journey uses is listed with the reason in the coverage report, under "Mocks".
- By default a mock goes on one journey, the shortest. `try on: every journey` on the mock,
  or `try mocks on: every journey` in the config, puts it on every journey that makes its call.
- The pass may take 30 minutes (`mocks: budget` in the config). This is apart from
  `--budget`, which limits the crawl. What was not reached is listed; `--only-mocks` goes on.
- What was tried is remembered in `.autoexplore/mocks.json`. Only new or changed pairs of a
  mock and a journey are tried again. `--only-mocks` also tries again what failed or was not
  called the last time, because the app may have changed.
- The first `explore` after the update that brought B-66 tries the mocks you already have once
  more, to see what is new with them.
- Ctrl+C while mocks are tried ends this part after the journey in progress, with exit code
  130. This is so in a normal `explore` too. `explore --only-mocks` goes on with the rest.
- A login that fails with the default data ends this part at once, with exit code 1.
- With no `mocks.yaml`, `explore` works as before. When the file has mistakes, or the front
  end's folder is not found, the crawl says so and goes on without mocks.

**What a mock brings (B-66).** A mock can show things the app's own data never shows. On the
sample bank, a mock that pauses your alerts adds a button "Resume alerts" to the Manage
notifications page. After every mock was tried, `explore` clicks what is new, and only that,
and writes a journey for each new way it finds.

- "New" means: the app never showed it there with its own data. A button that only moved is
  not new. A button with other words in the same place is: "Block card" that became "Unblock
  card". Numbers, amounts and dates do not count, so another balance is not new.
- The journey stands next to the one it started from:
  `<name>-with-<mock>-<the new button>.yaml`, with `run with: [<mock>]`. Its title is the
  screen and the button, such as "Card details, Unblock card".
- It takes pictures only from the new button on. The screens before it are pictured already,
  by the journey it started from.
- Error popups under a mock are not clicked. The journey ends on them.
- Forms are filled by the data rules, and the do-not-click list holds. Nobody is asked about a
  form: one that cannot be passed is listed in the coverage report.
- A journey that does not pass a second time goes to `journeys/generated/_unverified/`, and one
  that runs into an error screen after the new button to `_errors/`. `run` skips both.
- To keep a change you make to such a journey, copy it to the same place under
  `journeys/manual/`.
- The time counts towards `mocks: budget`. When it runs out, `--only-mocks` goes on.
- To switch this off, write this in `autoexplore.config.yaml`. Journeys already found stay:

  ```yaml
  mocks:
    explore new things: no     # yes when left out
  ```

- When the app itself has changed, but your mocks and journeys have not, run
  `explore --only-mocks --fresh`.

`--only-mocks` does only the mock pass, on the generated journeys that are there.

| With `--only-mocks` | |
|---|---|
| `--area <name>` | Try mocks only on the journeys of that area |
| `--budget <time>` | How long the mock pass may take, instead of `mocks: budget` |
| `--headless`, `--headed`, `--workspace` | As usual |
| `--fresh` | Forget what was tried, and try every mock again. The saved crawl stays |
| `--resume`, `--resolve`, `--max-journeys`, `--when-stuck`, `--no-mocks` | Refused with code 2, because nothing is crawled |

It ends with code 2 when there is no `mocks.yaml` or the mocks cannot be read, 1 when the
login fails with the default data, 130 after Ctrl+C, and 0 otherwise. Without
a saved crawl on this machine it prints each mock and its journeys on screen, because there is
no coverage report to add them to.

**Starting, pausing and resuming.**

- With no saved crawl, `explore` starts one. With a finished one, it starts a new crawl and
  keeps the old state in `.autoexplore/explore-previous/`.
- With an unfinished one (paused, stopped at the budget, or interrupted), plain `explore` is
  refused: add `--resume` to continue it or `--fresh` to start over.
- `--area <name>` must be one of the `entry points` in the seed (case does not matter). Only
  that top menu item is followed from home; everything else is recorded as outside the area.
  When that menu item leads back to the home page (the app opens on its Accounts page, and
  the area is Accounts), the home page is the area's start page and its contents are explored;
  their journeys go under `accounts/` (B-64). A crawl is resumed with the area it started with.
- Exit code 0 when the crawl finished or stopped at its budget or a limit (the last line
  says which, and how to continue), 1 when the login failed (at the start, or later while
  mocks were tried), 2 for a wrong use, 130 after Ctrl+C.

While it runs, the terminal shows one line per click: what was clicked, on which screen,
and where it led. Those lines show the app's text, like the output of `record`.

**It writes:**

| Output | Where |
|---|---|
| Journeys, positive and negative, with a target on every step | `journeys/generated/<area>/<flow>/...yaml` |
| Journeys of what a mock brings | next to the journey each started from, `<name>-with-<mock>-<button>.yaml` |
| Coverage report: screens, journeys, error screens (white pages included), skipped links, and how each tab and dropdown was treated | `reports/coverage.md` |
| Elements that need a test id | `reports/testid-worklist.md` |
| Forms it could not pass | the stuck queue, shown in the control center |
| A summary of what is new, changed or gone since the last crawl | on screen and in the coverage report |

**Good to know.**

- Press Ctrl+C once to pause after the click in progress; the crawl state is saved after
  every click. A second Ctrl+C ends at once, and `--resume` then does that click again.
  While mocks are tried, Ctrl+C works as described under "Mocks" above.
- It never clicks Log out, external links, or links that open a new tab. A link with no
  address that the app's code answers is clicked like a button; a tab it opens is closed at
  once. On a screen whose main button is off and that has no field, it opens each such link
  first, like documents before Continue (B-61).
- It reads what is in the page's `<main>` and, when the page puts its title and tabs above
  `<main>` in the same page container, those too. It clicks each tab, and each tab is a state
  of its own, so it goes on to the buttons the tab shows (B-63). A crawl saved before B-63 is
  best started again with `--fresh`.
- It fills forms and presses their main button, and clicks every other enabled button it
  meets, Save and Delete in a dialog included. Put anything that must never be clicked on
  the app you test into the do-not-click list of `explore.seed.yaml`.
- A journey file is written only when its text changed, so a second crawl of an unchanged
  app changes no file. A journey that is gone moves to `journeys/generated/_retired/` after
  a finished crawl of the whole app. One whose replay failed goes to
  `journeys/generated/_unverified/`, with the reason in the coverage report. One that ends
  on an error screen goes to `journeys/generated/_errors/`. `autoexplore run` skips all three
  folders; name a folder or file to run it anyway.
- Generated files are named `<variant>.yaml`, such as `mobile.yaml` (B-50). Files written
  before 10 Dec 2026 end in `-happy`; the next crawl renames them in place, except one whose
  copy under `journeys/manual/` has the old name. A generated file renamed by hand is not
  recognised: the crawl writes it again under its own name.
- A journey with no form is named after the first screen it opens past the area's start
  page, then the screens it goes on to, such as
  `pay-and-transfer/delete-this-transfer/successful.yaml`. A new journey whose name is taken
  gets the first button or screen where its way differs (`-via-<words>`); `-2` only when the
  ways are the same. A known journey keeps its file and its title. Delete a generated file to
  have its journey named afresh by the next crawl (B-58).
- An error screen is a screen that shows an error instead of its content: a dialog or a page
  message with one of the `error words` of `explore.seed.yaml` ("Something went wrong",
  "Unable to", ...), the app crashing under the development overlay ("Uncaught runtime
  errors"), or a white page. The crawl lists each one once in the coverage report and does
  not click inside it, so it never keeps going back. Messages under a field are form
  validation and never count.
- A journey through a form goes on to the end of its flow: Next, the review screen, Confirm,
  the one-time password and the result. A way back (Go back, Cancel) is tried once by the
  crawl but never kept in a journey: the part between going back and coming back is left out
  (B-52). Each form is photographed twice, on arrival and filled in
  (`snapshot: <screen> (filled)`, just before its main button).
- It moves only by clicking. It never uses the browser's back button, never reloads and
  never types an address after login, because that logs the session out.
- On a white page it records the page, logs in again and continues. It does not go back.
- It never writes anything in `journeys/manual/`. To take a journey over, move its file from
  `journeys/generated/` to the same place under `journeys/manual/`: the crawl then leaves it
  alone and writes no new copy.

### 3.5 `autoexplore run`

**What it does.** Replays journeys, one at a time, and reports which passed and which failed.
This is the regression test.

**When you use it.** Whenever the app has changed and you want to know what broke.

```
autoexplore run journeys/generated/pay-and-transfer/paynow/mobile-happy.yaml
autoexplore run journeys/generated/pay-and-transfer
autoexplore run --all --headless
autoexplore run --tag negative
autoexplore run --failed
autoexplore run --resume
autoexplore run --all --no-mocks
```

| Option | Meaning |
|---|---|
| `<file>` | Run one journey |
| `<folder>` | Run every journey in that folder and below |
| `--all` | Run everything |
| `--tag <tag>` | Run journeys carrying this tag, such as `negative` or `paynow` |
| `--failed` | Run only the journeys that did not pass in the last run: failed, blocked, skipped or not reached |
| `--resume` | Continue a run that was paused, stopped or interrupted, from the next journey with no result |
| `--no-visual` | Skip Applitools for this run, even if it is switched on. Local screenshots are still taken |
| `--fresh-login` | Log in again for every journey. Slower, but each journey is fully separate from the one before |
| `--no-mocks` | Play journeys with the default data only, whatever their `run with:` line says. A journey that names only mocks is left out. With `--resume`, the plays with a mock that are left are taken out of that run for good |

**How it behaves.**

- One login is used for the whole run. Between journeys it returns to the home screen by
  clicking (`common/go-home`).
- It logs in again by itself after a failed journey, after a white page, or if the session
  was lost. When you run one journey alone, it logs in first.
- A journey that says `use: []` starts logged out, in a browser of its own.
- A file in `journeys/manual/` replaces the generated file with the same path.
- It finds each element through the `target:` line of the step. If the first target fails
  and a later one works, the step passes and the report marks it as healed.
- `snapshot` steps save a screenshot and, when Applitools is on, send a visual check: one
  Applitools batch per journey and one test per snapshot, named to the team's standard
  (ARCHITECTURE 12). Blank pages are skipped. A visual difference does not fail the
  journey, nor does an upload error; both are listed separately. The results arrive at the
  end of the run (or before a pause), so the last line can take a minute while Applitools
  finishes drawing.
- With Applitools on, it first warns about each journey of the run whose title another
  journey of the same application also has: their tests would get the same names and share
  baselines (B-58). The run goes on; give one of them another title.
- On a failure it stops that journey, saves a screenshot, a trace and the reason, and moves
  to the next.
- A journey whose shared flow fails (for example the login) is marked **blocked**. After
  three blocked journeys in a row the run stops and marks the rest **skipped**, so a broken
  login does not fail every journey one by one. Fix the flow, then use `run --failed`.
- A journey file with a mistake is not run. It fails with the reason "Journey file error" and
  the same message `lint` gives.
- Ctrl+C once pauses after the current journey. Ctrl+C twice stops at once.
- You must say what to run: a file, a folder, `--all`, `--tag`, `--failed` or `--resume`.

**Mocks.** A journey with the line `run with: [default, card-empty]` is played once with the
app's own data and once with each mock it names (section 3.13).

- All plays with the default data come first. The plays with a mock come after them, each
  with its own fresh login.
- Each play has its own result, such as `Home (with card-empty)`. `--failed` and `--resume`
  work play by play.
- A play fails with "Mock not used" when all its steps passed but the app never made the
  mock's call.
- A mock switched off with `skip: yes` is not played. A mock that cannot be used, for example
  because its file is gone, fails its own play only.
- When `mocks.yaml` or the front end's folder cannot be read, and a journey of the run names a
  mock, the run does not start (code 2).
- The Applitools test name of a play with a mock ends with the mock's name:
  `openCard_cardDetails` and `openCard_cardDetails_cardEmpty`. A renamed mock starts new
  baselines.

**In the terminal.** One line per journey as it finishes, then a summary:

```
[1/5] ✓ Transfer to my own account, dated tomorrow  (8.2 s, logged in)
[2/5] ✗ PayNow to a mobile number  (13.1 s)
      Element not found: The target matched nothing on the page.
      Step "click: PayNow" (journeys/manual/pay-and-transfer/paynow/mobile-happy.yaml, line 14)
...
Run 2026-12-07-0930 finished.
5 journeys: 4 passed, 1 failed. Logged in 2 times.
Report: reports/2026-12-07-0930/index.html
```

The report adds the detail, for example "testid=card-paynw: No such test id on this page.
Closest test ids here: card-paynow, nav-pay, payee-table." A healed step and a step found by
its visible text are listed under their journey too, with the file and line to update.

**Output.** In `reports/<run-id>/`: `index.html` (totals, and per journey the result, the
failure reason, the failing step, the last good step and a screenshot), `results.json` (the
same for programs), `pictures/` (every snapshot), `failures/` and `traces/`. The run also
rewrites `reports/testid-worklist.md`. The command ends with code 0 when everything passed,
1 when something failed, 2 when the setup is wrong, 130 when the run was paused or stopped.

### 3.6 `autoexplore record`

**What it does.** Opens a visible browser, logs in, and writes down what you do as a journey.

**When you use it.** To add a journey the explorer did not find, to replace a generated
journey that broke after an app change, and to record the login flow itself.

```
autoexplore record --name pay-and-transfer/paynow/mobile-happy
autoexplore record --flow common/login
autoexplore record --flow common/go-home --after common/login
autoexplore record --name services/edit-email --after services/open-your-details
```

| Option | Meaning |
|---|---|
| `--name <path>` | Record a journey and save it as `journeys/manual/<path>.yaml`. Use the same path as a generated journey to replace it. The tool logs in first |
| `--flow <path>` | Record a shared flow and save it as `journeys/<path>.yaml`, such as `common/login`. The tool does not log in first: it opens the login page and you start there |
| `--after <journey or flow>` | Replay this journey or flow first, then start recording from where it ends. The tool logs in first, also for a shared flow |
| `--title <text>` | The title written on the first line of the file. Default: made from the last part of the path, `mobile-happy` becomes "Mobile happy" |

Give `--name` or `--flow`, not both.

**How to use it.**

1. Start the command. A browser window opens, and the terminal says when recording has
   started.
2. Do the journey in the browser, at your own speed. Each step appears in the terminal as it
   is recorded.
3. Press Enter in the terminal, or close the browser window. The journey is saved and the
   terminal shows where.
4. Replay it once: `autoexplore run journeys/manual/<path>.yaml`.

Ctrl+C ends the recording without saving.

**What is written.**

| You | Step |
|---|---|
| Click a button, link, card, tab, menu item | `click` |
| Type in a field | One `fill` with the final text |
| Type a one-time password | One `fill` with all the digits |
| Open a dropdown and pick an option, or pick a radio | One `select` |
| Pick a day in a calendar | One `pick date`, written as `today`, `tomorrow` or `in 9 days` |
| Tick or clear a checkbox or switch | `check` or `uncheck` |
| Choose a file | `upload` (a replay attaches the workspace's sample file) |
| Press Enter in a field | `press: Enter` with the field as its target. The click the browser then makes on the form's button is not written |
| Press an arrow key in a field with suggestions | `press: ArrowDown` or `press: ArrowUp` |
| Choose a menu item or an option with the arrow keys and Enter instead of the mouse | The same `click` or `select` the mouse gives |
| Close a dialog or menu with Escape or by clicking beside it | `press: Escape` |

- Every step gets its `target:` line, picked by the same rules as the explorer and checked on
  the page before it is written. A test id, an `id` or a `name` is written alone. Anything
  weaker is written as a short list, with the visible text as its last entry.
- Each new screen adds `on screen` with its `route:`, or with `target: dialog` for a dialog,
  and then `snapshot`. A journey always ends with `snapshot`. A shared flow gets no
  snapshots and always ends with `on screen`.
- Going back to a page after a dialog closes counts as a new screen, so it gets `on screen`
  and `snapshot` again. Delete the ones you do not want checked.
- A click on plain text or empty space is not written. Neither are hovering and scrolling.
- Not recorded yet: a double-click, a right-click, dragging, a slider, and what you do in
  another tab that a link opened. Such a tab stays open for you, behind the app's tab; the
  click that opened it is written, and a replay closes the tab at once (B-61).

**Passwords and other secrets.**

- A value that is in `secrets.local.yaml` is written as its name, such as
  `${login.password}`, never as typed.
- Anything else typed into a password field is not written either. The step gets a name such
  as `${recorded.new-password}`, and the terminal tells you the line to add to
  `secrets.local.yaml`. Until you add it, `lint` and `run` report that the name has no value.
  The same password typed again ("confirm new password") gets the same name.
- So put the login into `secrets.local.yaml` before you record the login flow.

**Things to know.**

- If the file exists already, the old one is kept beside it with `.bak` added to its name.
- With `--after <journey>` the new file starts with a copy of that journey's steps, so it
  runs alone. With `--after <shared flow>` the flow is added to the `use:` line instead.
- The names after each command are the texts you saw on screen. Reword them freely.
- A screen is named by the heading it shows. Two screens have a fixed name instead: the
  `home page` of the config is always "Home" and the `login page` is always "Login". A home
  page often greets you by name, and a greeting is no name for a screen.
- Comments in the journey named by `--after` are not copied. Its steps are.
- The terminal shows each step once it will not change any more, so a `fill` appears when
  you leave the field.
- Only clicks inside the app's own page are recorded, not inside an embedded frame.
- `--headless` is refused, because you click in the window.
- Exit code 0 when the file was saved, 1 when nothing was done or the starting point could
  not be reached, 2 for a wrong use, 130 after Ctrl+C.

### 3.7 `autoexplore guide`

**What it does.** Reads a short waypoint file that you wrote and turns it into a full journey.
It clicks each waypoint and fills each form by itself.

**When you use it.** When you know the path and do not want to click through it or wait for a
full crawl.

```
autoexplore guide guides/paynow-mobile.yaml
autoexplore guide guides/paynow-mobile.yaml --headless
```

**Input.** A guide file (format in `YAML_COMMANDS.md`, section 9).
**Output.** A journey in `journeys/manual/` at the path given by `save as:`, with a target on
every step, replayed once to confirm it works. If a waypoint cannot be found, fits more than
one element, or a form cannot be passed, it stops and says which one.

### 3.8 `autoexplore lint`

**What it does.** Checks journey, flow and guide files without opening a browser.

**When you use it.** After editing any file by hand.

```
autoexplore lint
autoexplore lint journeys/manual/pay-and-transfer/paynow/mobile-happy.yaml
```

With no path it checks every file under `journeys/` and `guides/`. With a file or a folder it
checks only that.

**It reports as errors:** unknown commands with a suggested spelling; steps that touch an
element but have no `target:` line; targets that are not written correctly; a detail line the
command does not have, or one it needs and lacks; missing `use:`; a shared flow that does not
exist; a `${...}` value that is in neither the config nor the secrets file; an `upload` file
that is not in the workspace; broken indentation, tabs, and a line written twice; and a name
in a `run with:` line that `mocks.yaml` does not have.

With no path, `lint` also checks `mocks.yaml`: its own mistakes, and for each mock that is not
switched off, the API names, response codes and JSON files it points at in the front end's
folder. These are errors too. With a path, only the names in `run with:` are checked.

**As warnings:** `text=` targets, because they work in one language only; raw `css=` targets;
`go back`, `reload` and (after login) `open` steps while the config says they log the session
out; a fixed date that has already passed; and, while Applitools is switched on, a journey
with the same title as another one in the same application (punctuation aside), since
their Applitools tests would get the same names and share baselines (B-58). `run` gives the
same warning before it starts, for the journeys it is about to run.

Every message has the file and the line, and most say how to fix it:

```
journeys/manual/pay/paynow.yaml, line 12: step "fill: Amount (SGD)" has no target.
  Add a "target:" line under it, or record the step with "autoexplore record".
journeys/manual/pay/paynow.yaml, line 19: unknown command "clik". Did you mean "click"?
2 files checked: 2 errors, 0 warnings.
```

It ends with code 0 when there are no errors, and 1 when there are. Warnings alone do not
change the code.

### 3.9 `autoexplore commands`

**What it does.** Prints every word allowed in a journey file, with an example of each.

```
autoexplore commands
autoexplore commands --write
```

`--write` regenerates the command tables of `docs/YAML_COMMANDS.md` from the tool's own
definitions, so the help can never be out of date. Only the parts between the
`<!-- generated: ... -->` markers of that file are rewritten; the text around them is kept. A
unit test fails when the file and the tool disagree. The Help page of the control center will
be written the same way when the control center is built.

### 3.10 `autoexplore report`

**What it does.** Opens a report in your normal web browser.

```
autoexplore report
autoexplore report --run 2026-12-07-0930
autoexplore report --coverage
autoexplore report --worklist
```

| Option | Meaning |
|---|---|
| none | The report of the latest run |
| `--run <id>` | The report of an earlier run |
| `--coverage` | The coverage report from the last crawl |
| `--worklist` | The list of elements that need a test id |

It also prints the path of the file. Set the environment variable `AUTOEXPLORE_NO_OPEN=1` to
print the path only, without opening anything, for example on a machine with no screen.

### 3.11 `autoexplore ui`

**What it does.** Starts the control center, a page on your own machine
(`http://127.0.0.1:4700`) from which every command above can be started and watched.

```
autoexplore ui
autoexplore ui --port 4800
```

The page itself opens in your normal browser. The automated browser used by a crawl or a run
started from the page is shown or hidden according to the "Show browser" switch. The page
accepts connections only from the same machine.

### 3.12 `autoexplore retarget`

**What it does.** Changes one target into another in every journey that uses it.

**When you use it.** After the team renames a test id in the app. Because every step carries
its own target, the old one may appear in hundreds of journey files.

```
autoexplore retarget --from testid=paynow-next --to testid=paynow-continue --dry-run
autoexplore retarget --from testid=paynow-next --to testid=paynow-continue
```

| Option | Meaning |
|---|---|
| `--from <target>` | The target as it is written in the journeys today |
| `--to <target>` | The target to write in its place |
| `[path]` | Limit the change to one folder. Default: all journeys |
| `--dry-run` | Only list the files and lines that would change |
| `--include-manual` | Also change files in `journeys/manual/`. Without it they are only listed, because that folder belongs to people |

**Output.** The number of files and steps changed, and a list of them with their lines.

Only the target itself is rewritten. Comments, spacing and the order of lines stay exactly as
they were. A target is matched by meaning, not by spacing, so `form>button[1]` and
`form > button[1]` are the same target. Journeys in `_retired/` are not touched.

### 3.13 `autoexplore mocks`

**What it does.** Reads the front end team's own tests and writes the mocks it finds into
`mocks.yaml`. A mock is another answer for a chosen API call: a JSON file the team already
keeps next to its tests. AutoExplore gives that answer in its own browser only. Every other
call goes to the app's own mock server, and that server is not changed. The tool only reads the
front end's folder. It runs nothing in it and changes nothing in it.

**When you use it.** Once when you start with mocks, and again when the front end team has
added tests.

```
autoexplore mocks
autoexplore mocks services accounts
```

| Option or value | Meaning |
|---|---|
| none | Read all the tests under the e2e folder |
| `[folder...]` | Read only these folders of the e2e folder, such as `services` |
| `--workspace <folder>` | As usual |

**How to use mocks, step by step.**

1. Tell the tool where the front end's test folder is. In `autoexplore.config.yaml`:

   ```yaml
   mocks:
     e2e folder: ../front-end/e2e     # from the workspace folder, or a full path
   ```

   The folder must hold `constant.ts`, with the address of each API under `API_ROUTE`. For
   another file name, add `constants file:`. `init` also writes
   `explore new things: yes`: `explore` then clicks what is new with a mock (section 3.4).
2. Run `autoexplore mocks`. It drafts `mocks.yaml` in the workspace.
3. Read `mocks.yaml`, and the list of what was not drafted
   (`reports/mocks-not-drafted.md`). Rename mocks, switch one off with `skip: yes`, or add one
   by hand.
4. Run `autoexplore explore --only-mocks`, when the journeys are there already. Or run a
   normal `autoexplore explore`, which tries the mocks after its crawl. It adds the `run with:`
   lines, and the journeys of what is new with a mock. Look at "Mocks" in
   `reports/coverage.md`.
5. Run `autoexplore run`, on the files or folders you want, or with `--all`.
6. In Jenkins, only `run`. Start the front end and its mock server, then `autoexplore run`,
   as on the laptop. Commit `mocks.yaml` and the journeys with their `run with:` lines. No
   explore is needed there.

The first run of anything always uses the app's own mock server, with no call answered by the
tool. Mocks come only after that, and only for a journey that makes the mock's call. In
Applitools, a play with a mock gets the mock's name at the end of its test name.

**What `mocks.yaml` looks like.**

```yaml
card-empty:
  PRODUCT_CARD_DETAIL: accounts/mocks/product-card-detail-empty.json
details-error:
  CORE_BALANCES: accounts/mocks/balances.json
  GET_ACCOUNT_DETAILS:
    file: accounts/mocks/account-details.json
    response code: GENERAL_EXCEPTION     # a name from RESPONSE_MAPPING, or a code in quotes
    response description: GENERIC_ERROR  # a name from RESPONSE_MESSAGE, or a text in quotes
  main api: GET_ACCOUNT_DETAILS
card-blocked:
  PRODUCT_CARD_DETAIL: accounts/mocks/card-blocked.json
  skip: yes
```

| Line | Meaning |
|---|---|
| The name (`card-empty`) | Letters, digits, `-` and `_`. Not `default` |
| `API_NAME: file.json` | The API by its name in `API_ROUTE`, and its file from the e2e folder. Several APIs under one name are one mock |
| `response code`, `response description` | Written into a copy of the JSON. The file is not changed. One word without quotes (any case) is a name from `constant.ts`. In quotes, as a number or as several words it is the text itself |
| `status` | The HTTP status. 200 when left out |
| `main api` | The API that decides which journeys the mock is for. Without it: the last one with a response code, else the last one |
| `try on` | `shortest journey` or `every journey`, for this mock only |
| `skip: yes` | The mock is not used anywhere, and `mocks` does not draft it again |

Only one mock is used at a time.

**What it writes.** It only adds. Text that is in `mocks.yaml` is never changed, and a mock
with the same APIs, files, codes and descriptions is not added twice, whatever its name. Each
new mock gets a comment with the test it came from. A draft is named after the main API's file,
with the name of the response code when one is set, or of the description when only that is set.

A test whose data is made in code cannot be read without running it. It is not drafted. It is
printed and saved in `reports/mocks-not-drafted.md` with its file, line and title. To use one,
save its answer as a JSON file in the front end's folder and add the mock by hand. When there
is nothing to list, the file is removed.

**Output.** How many test files were read and how many mocks were found, added and there
already. A warning lists mocks that cannot be used yet. It ends with code 0 when the draft was
made, warnings included, and 2 when it could not be made: no `e2e folder` in the config, a
folder or `constant.ts` that is not there, or mistakes in `mocks.yaml`.

## 4. Typical ways of working

**First time on a new app**

```
autoexplore init my-bank
autoexplore doctor
autoexplore record --flow common/login
autoexplore record --flow common/go-home --after common/login
autoexplore explore --when-stuck ask
autoexplore report --coverage
```

For a long unattended crawl, use `autoexplore explore --headless` instead: forms it cannot
pass are parked in the stuck queue and you resolve them afterwards.

**After the app has changed**

```
autoexplore run --all --headless
autoexplore report
autoexplore run --failed
```

**A generated journey broke because the screen changed**

```
autoexplore record --name pay-and-transfer/paynow/mobile-happy
autoexplore run journeys/manual/pay-and-transfer/paynow/mobile-happy.yaml
```

**A test id was renamed in the app**

```
autoexplore retarget --from testid=paynow-next --to testid=paynow-continue --dry-run
autoexplore retarget --from testid=paynow-next --to testid=paynow-continue
autoexplore run journeys/generated/pay-and-transfer/paynow
```

**Checking a page with other answers (mocks, section 3.13)**

```
autoexplore mocks
autoexplore explore --only-mocks
autoexplore run --all --headless
```

**Stopping for the day in the middle of a long run**

```
(press Ctrl+C once)
autoexplore run --resume --headless
```
