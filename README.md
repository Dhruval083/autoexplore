# AutoExplore

AutoExplore tests a React + Material UI web app that runs on your own machine, such as a
banking app on `http://localhost:3000` with mock data. It does three things:

- **Explore.** It logs in, clicks through every screen by itself, fills forms with sample
  values, and writes each path it completed as a journey: a short, readable YAML file.
- **Record.** You click through the app and it writes the journey for you.
- **Run.** It replays the journeys as regression tests and gives a pass or fail report, with
  screenshots, and optionally visual checks in Applitools.

It can also check a page with other API answers (**mocks**), such as an empty list or an
error, using the JSON files your front end team already keeps with its tests (section 9).

There is no AI in it. Everything runs on your machine. Nothing is sent anywhere, except the
Applitools upload when you switch it on.

This page is the setup guide, in the order a first-time user needs it. The full detail of
every command is in [`docs/CLI_COMMANDS.md`](docs/CLI_COMMANDS.md), and the words used inside
journey files are in [`docs/YAML_COMMANDS.md`](docs/YAML_COMMANDS.md). What is built so far:
[`docs/PLAN.md`](docs/PLAN.md).

**Contents**

1. [Before you start](#1-before-you-start)
2. [Install](#2-install)
3. [Run it with npx, from your workspace folder](#3-run-it-with-npx-from-your-workspace-folder)
4. [Create a workspace](#4-create-a-workspace)
5. [Check the setup: doctor](#5-check-the-setup-doctor)
6. [Record the login and the way home](#6-record-the-login-and-the-way-home)
7. [Let it find journeys: explore](#7-let-it-find-journeys-explore)
8. [Record a journey by hand: record](#8-record-a-journey-by-hand-record)
9. [Replay journeys: run](#9-replay-journeys-run)
10. [Running with no window: --headless](#10-running-with-no-window---headless)
11. [Every setting in the workspace files](#11-every-setting-in-the-workspace-files)
12. [Every flag, and the commands it works with](#12-every-flag-and-the-commands-it-works-with)
13. [Applitools: names, baselines, Ultrafast Grid and classic](#13-applitools-names-baselines-ultrafast-grid-and-classic)
14. [The workspace folders and what each is for](#14-the-workspace-folders-and-what-each-is-for)
15. [probe, and the other commands](#15-probe-and-the-other-commands)
16. [Other commands](#other-commands)
17. [Where things are](#where-things-are)

## 1. Before you start

| You need | Why | How to check |
|---|---|---|
| Node.js 24 LTS (22.12 or newer also works) | The tool is written in TypeScript and runs on Node.js | `node -v` |
| npm (comes with Node.js) | Installs the tool's packages | `npm -v` |
| Git | To get the code | `git --version` |
| Google Chrome, or Playwright's own Chromium | The browser the tool drives. `browser: use` in the config picks which | `doctor` checks it |
| The app, running on `localhost` | The tool only ever opens the app you name in the config | Open it in your browser |
| For Applitools only: the API key, the server address, the office proxy and, behind a Kerberos proxy, the team's prebuilt `kerberos` file | The visual checks upload through that proxy | `doctor` checks it once Applitools is switched on |

The Kerberos part is built for Apple Silicon Macs, because that is what the team's prebuilt
file is for.

## 2. Install

Once per laptop, in a terminal:

```
git clone https://github.com/Dhruval083/autoexplore.git AutoExplore
cd AutoExplore
npm install
```

`npm install` may end with a note that the install script of `esbuild` was not run. That is
fine: the tool was checked from a clean install with that note showing.

If `doctor` later says the browser cannot start, either run `npx playwright install chromium`
(downloads Playwright's Chromium), or install Google Chrome and set `browser: use: chrome` in
the config. On a network that blocks the download, use Chrome.

### Kerberos: only for Applitools behind an office proxy

Skip this unless Applitools uploads must go through a proxy that logs in with Kerberos
(`APPLITOOLS_PROXY_AUTH=negotiate` in the `.env`, see section 11). Applitools' own package then
needs the native `kerberos` package, and an office network usually blocks its download, so
the team keeps a prebuilt file.

1. Make a folder named `vendor` at the top of the AutoExplore folder:

   ```
   cd AutoExplore
   mkdir -p vendor
   ```

2. Copy the team's prebuilt file into it. Its name starts with `kerberos-` and ends with
   `-darwin-arm64.tgz`. Only that one file is needed. Git ignores the `vendor` folder, so the
   file is never committed.
3. There is nothing to run. When a run needs it, the tool unpacks the file into
   `node_modules/kerberos` by itself, also after every `npm install`.
4. If macOS refuses to open it ("kerberos.node" Not Opened, or "Apple could not verify"), the
   file still carries macOS's quarantine mark of a download. If you trust the team's file,
   run this in the AutoExplore folder, then run `doctor` again:

   ```
   xattr -d com.apple.quarantine vendor/kerberos-*.tgz
   xattr -dr com.apple.quarantine node_modules/kerberos
   ```

5. Kerberos uses your own ticket. If the proxy refuses the login, run `klist` to see that you
   have one.

### Optional: try it on the sample bank first

The repository comes with a sample bank app and a ready workspace for it. In one terminal:

```
npm run mock
```

In a second terminal:

```
cd workspaces/mock-bank
npx autoexplore doctor
npx autoexplore run --all
npx autoexplore report
```

The sample bank's login is `demo.user` / `Demo@1234`, and its one-time password is `123456`.

## 3. Run it with npx, from your workspace folder

Every command is typed as `npx autoexplore <command>`, from inside your workspace folder:

```
cd AutoExplore/workspaces/my-bank
npx autoexplore doctor
```

**Why `npx` and not `npm`.**

- `npm` is the package manager. It installs packages (`npm install`) and runs the scripts
  listed in `package.json` (`npm run check`). It has no command called `autoexplore`, so
  `npm autoexplore run` stops with npm's "Unknown command".
- `npm install` puts the `autoexplore` command into `AutoExplore/node_modules/.bin/`. That
  folder is not on your PATH, so typing `autoexplore` alone gives "command not found".
- `npx autoexplore` looks for the command in `node_modules/.bin` of the folder you are in,
  then of each folder above it. From any folder inside `AutoExplore` it finds the one you
  installed.
- Outside the `AutoExplore` folder it finds nothing, and npx offers to download a package
  named `autoexplore` from the internet. Answer no: that would be someone else's program.

**Why from the workspace folder.** A workspace is the folder that holds one app's settings
and journeys (section 4). Every command works on the folder you are in. From another folder
it stops with "There is no autoexplore.config.yaml in ...". You can also name the workspace
instead of going into it:

```
npx autoexplore doctor --workspace workspaces/my-bank
```

So keep your workspaces inside the AutoExplore folder, under `workspaces/`, and `cd` into one
before you start.

## 4. Create a workspace

Once per app:

```
cd AutoExplore
npx autoexplore init workspaces/my-bank
cd workspaces/my-bank
```

`init` creates the folder and fills it with starter files. A file that is already there is
never overwritten: it is listed as "kept", so `init` is safe to run twice. With no folder name
it sets up the folder you are in. It then prints the next steps.

| It creates | What it is | What you do with it |
|---|---|---|
| `autoexplore.config.yaml` | The app's settings: address, browser, timeouts, Applitools | Check `base url`, `login page` and `home page` |
| `explore.seed.yaml` | Hints for the explorer: where to start, what never to click, limits | Check `entry points` (the top menu items) and `do not click` |
| `data-rules.yaml` | Sample values for form fields: amount, mobile number, email | Add rules when a form needs a special value |
| `secrets.local.yaml` | The login | Replace `YOUR_USERNAME` and `YOUR_PASSWORD`. Never committed to git |
| `.env.example` | A sample `.env` for Applitools: key, server, proxy | For Applitools only: copy it to `.env` and fill it in |
| `.gitignore` | Keeps `secrets.local.yaml`, `.env` and the tool's own state out of git. Reports go to git without their pictures, failure screenshots and traces | Nothing |
| `journeys/common/login.yaml` | A starter login flow: username and password by their test ids, the log in button, the one-time password dialog, then the home page | Run `doctor`; if its login check fails, record it again (section 6) |
| `journeys/common/go-home.yaml` | A starter flow back to the home page: a click on the Accounts menu item | Same: record it again if `doctor` says it fails |
| `journeys/generated/`, `journeys/manual/`, `guides/`, `reports/` | Empty folders (section 14) | Nothing |
| `fixtures/sample-upload.pdf` | A one-page PDF that every upload field gets | Nothing |

A login value left at `YOUR_USERNAME` or `YOUR_PASSWORD` is reported by `doctor`. A `.env`
line left at its sample value (`YOUR_API_KEY`, `SERVER_URL`, `PROXY_URL`) is skipped, as if it
were not there.

Then:

1. In `autoexplore.config.yaml`, set the base URL, login page and home page of your app.
2. In `secrets.local.yaml`, put the login of the mock user.
3. For Applitools only: `cp .env.example .env`, fill in `.env`, and set
   `applitools: enabled: yes` in the config.

Every setting is explained in section 11.

## 5. Check the setup: doctor

```
npx autoexplore doctor
```

`doctor` is a health check. It tests each thing the tool needs and says how to fix what is
wrong. It changes nothing. Use it after `init`, after recording the login, on a new laptop,
and whenever something behaves oddly. It takes about half a minute.

It checks, in order: Node.js; the packages; the browser; the workspace files (and a login
still at its sample value); that the app answers at the base URL; that the login flow
reaches the home page and `common/go-home` leads back to it; React, Material UI and how many
elements have a test id; which components it recognises on the login and home pages; which of
reload, back and a typed address log the session out (it tells you what to set for
`back and reload log out`); fingerprint and "security guard" scripts; the upload file; and,
when Applitools is switched on, the key, server, proxy, Kerberos and a connection test.

| Flag | When to use it |
|---|---|
| `--details` | A check failed and you want the full reason: the message, the targets that were tried, the step as written. These lines start with `detail:` and can show text from the page, so keep that output to yourself |
| `--headless` | No browser window on screen |
| `--headed` | Show the browser window, whatever the config says |
| `--workspace <folder>` | Check a workspace other than the folder you are in |

Without `--details` the output holds no page text, no values, no test ids and no names, so a
photo of it is safe to share. It ends with code 0 when nothing is wrong and 2 otherwise.

A slow login page does not make `doctor` fail. It waits up to `first visit to an area` for
the app to answer. If the login flow stops before the password is typed, it tries the login
once more, giving every step that same longer wait, and tells you it passed only on the
second try. If your runs also stop at the login, raise `step` in the config, or add the
login page's loader to `busy indicators`.

## 6. Record the login and the way home

`init` already writes a login and a way home: open `/`, the username and password by their
test ids, Log in, the one-time password dialog, Submit, then the home page; and a click on
the Accounts menu item. If `doctor`'s login check passes, skip this section. If it fails
because your login page is different, record both again:

```
npx autoexplore record --flow common/login
npx autoexplore record --flow common/go-home --after common/login
npx autoexplore doctor
```

**Why both are needed.** Every journey starts with `use: common/login`, so the login is
written once and shared. `run` logs in once for a whole run, and between journeys it goes
back to the home page by clicking, with `common/go-home`. It never types an address or
reloads, because on a banking app that logs the session out. `explore` uses both flows the
same way.

**What you do.** The first command opens the login page: log in by hand, wait for the home
page, press Enter in the terminal. The second opens the app already logged in: click the home
item of the menu, press Enter. The starter files are kept beside the new ones with `.bak`
added. Then run `doctor` again: its login check must pass now.

Put the login in `secrets.local.yaml` before you record, so the flow is written with
`${login.username}` and `${login.password}` instead of what you typed.

## 7. Let it find journeys: explore

```
npx autoexplore explore
```

`explore` logs in, clicks through the app by itself, fills each form with the data rules,
presses its main button, and writes one journey file for every path it completed. It replays
each new journey once from a fresh login before saving it. It moves only by clicking.

| Flag | What it does |
|---|---|
| `--area <name>` | Crawl only one top menu item. The name must be one of `entry points` in `explore.seed.yaml`, such as `"Pay & transfer"` (quotes because of the spaces); case does not matter |
| `--budget <time>` | Stop by itself after this long, such as `2h` or `45m`. Continue later with `--resume` |
| `--max-journeys <n>` | Stop once this many journeys can be written, then write them. Good for a first try |
| `--resume` | Continue a crawl that was paused (Ctrl+C), stopped at its budget, or interrupted |
| `--fresh` | Forget the saved crawl and start over. The old one is kept in `.autoexplore/explore-previous/`. Journey files and `journeys/manual/` are not touched. With `--only-mocks`: try every mock again |
| `--when-stuck ask` | When a form cannot be passed, the terminal rings and the browser waits for you to fill it once. If nobody answers within `ask timeout` (5 minutes), the form is parked |
| `--when-stuck park` | Park such forms in the stuck queue and go on. Always used with `--headless` |
| `--resolve` | Later, go through the parked forms in a visible window, one by one; you fill each once. Give it alone. It writes no journeys |
| `--only-mocks` | No crawl. Only try mocks on the journeys that are there: new or changed ones, and those that failed or were not called the last time (section 9). Goes with `--area`, `--budget` and `--fresh` |
| `--no-mocks` | Crawl and write journeys, and leave mocks out |
| `--headless`, `--headed` | With or without a browser window (section 10) |

What you fill in for a stuck form is saved as a rule for that screen in `data-rules.yaml`, so
the next crawl passes it alone. A password is saved only as its `${...}` name.

**Crawling all the areas.** Pick one way:

- **The whole app in one crawl.** Plain `npx autoexplore explore`. It starts at home and
  follows every top menu item, until it has seen everything or reaches `total screens`.
- **One area at a time.** Run each area of `entry points` on its own:

  ```
  npx autoexplore explore --area "Accounts"
  npx autoexplore explore --area "Pay & transfer"
  npx autoexplore explore --area "Wealth"
  npx autoexplore explore --area "Services"
  ```

  Each finished crawl is kept in `.autoexplore/explore-previous/` when the next one starts,
  and the journeys of earlier areas stay: files are retired only after a finished crawl of
  the whole app. If one stops at its budget, finish it with `--resume` before the next area.
- **In pieces over several sittings.** `--budget 2h`, then `--resume` the next time. Ctrl+C
  also pauses after the click in progress.
- **Overnight.** `--headless` (forms it cannot pass are parked), then `--resolve` in the
  morning.

With an unfinished crawl saved, plain `explore` is refused: add `--resume` to continue it or
`--fresh` to start over.

**Where it saves and how files are named.**

| What | Where |
|---|---|
| Journeys | `journeys/generated/<area>/<flow>/<variant>.yaml` |
| Journeys whose first replay failed | `journeys/generated/_unverified/` |
| Journeys that end on an error screen | `journeys/generated/_errors/` |
| Journeys the last whole-app crawl could no longer reach | `journeys/generated/_retired/` |
| Coverage, stuck forms, test-id worklist | `reports/coverage.md`, `reports/stuck.md`, `reports/testid-worklist.md` |
| Rules learned from you | `data-rules.yaml` |
| The crawl's own memory (not for people) | `.autoexplore/explore/`, `.autoexplore/journeys.json` |

The name is made from the path. `<area>` is the top menu item. `<flow>` is what the journey
does: the last breadcrumb of the form it fills, or, when it fills no form, the first screen
it opens past the area's start page. `<variant>` is how it differs: the tab or option chosen
on the way, and for a journey with no form the screens it goes on to (else `main`). A part
named like the area or the flow is left out. Lower case, words joined with `-`, `&` written
as `and`. So PayNow to a mobile number becomes
`journeys/generated/pay-and-transfer/paynow/mobile.yaml`, and a journey that opens "Delete
this transfer" and ends on "Successful" becomes
`journeys/generated/pay-and-transfer/delete-this-transfer/successful.yaml`. The title uses
the same words ("Delete this transfer, Successful"), so each journey's Applitools tests have
their own names.

When two journeys would get the same name, the second gets the first button or screen where
its way differs, such as `successful-via-remove.yaml`. Only two journeys through exactly the
same buttons and screens get `-2`, `-3`. A journey keeps its file and its title from crawl to
crawl. To have one named again by these rules, delete its file in `journeys/generated/` and
explore again (B-58).

**What a form journey looks like.** A journey through a form always goes on to the end of
the flow: fill the form, `snapshot: <screen> (filled)`, Next, the review screen, Confirm, the
one-time password, and the result screen. The crawl tries Go back once, to see where it
leads, but a journey never keeps it: if a path went back and came forward again, the detour
is cut out (B-52).

**Errors.** An error screen is one that shows an error instead of its content: a dialog or a
page message with one of the `error words` of the seed ("Something went wrong", "Unable to",
...), the app crashing, or a white page. The crawl lists each one once in the coverage report
and does not click inside it, so it never keeps going back. A journey that ends on one goes
to `_errors/`. After a white page it logs in again and goes on. Messages under a field are
form validation and never count.

**When you run it again.**

- Each journey is remembered by its path through the app, not by its file name. The same path
  updates the same file. A file is written only when its text changed, so a second crawl of an
  unchanged app changes no file.
- A file is overwritten when the same path now has different targets, labels or steps.
- A new path gets a new file. A path that is gone moves to `_retired/`, only after a finished
  crawl of the whole app (never after `--area` or a stop at a limit).
- A journey in `_unverified/` is tried again only when its text changes. One in `_errors/`
  moves back to `generated/` when a later crawl gets through without the error.
- `journeys/manual/` is never written. To take over a generated journey, move its file to the
  same place under `journeys/manual/`: the crawl then leaves it alone and writes no new copy.
  A generated file renamed by hand is not recognised: the crawl writes it again under its own
  name, and both run.

**The three reports.**

| File | What is in it |
|---|---|
| `reports/coverage.md` | What the crawl found: screens and routes, journeys per area, error screens and white pages, stuck forms, how each tab, dropdown and radio group was treated, what it did not click and why, external and new-tab links it skipped, and what is new, changed or gone since the last crawl |
| `reports/stuck.md` | The forms it could not pass: the screen, the clicks that reach it, the fields (labels and kinds), the values tried (secrets masked), and a picture in `.autoexplore/explore/stuck/`. Clear it with `--resolve` |
| `reports/testid-worklist.md` | For each screen, the elements with no usable test id, with a suggested one. Elements found only by their visible text come first. Hand it to the developers. `run` rewrites it too |

It never clicks Log out, external links or links that open a new tab. It does click every
other enabled button, Save and Delete in a dialog included, and links with no address that
the app's code answers, so put anything that must never be clicked into `do not click` in the
seed. A tab the app opens anyway, such as a document, is closed at once (B-61).

Tabs are clicked too, also when a page puts its title and tabs above its `<main>` and only
the chosen tab's content inside it; each tab is explored on its own (B-63). The sample bank
has such a page: Wealth, then Bond portfolio. A crawl saved before this change is best
started again with `--fresh` rather than `--resume`.

When the page after login is itself an area's page, such as Accounts, `--area "Accounts"`
explores that page: the Accounts menu item leads back to it, and explore then treats the page
as the start of the area and writes its journeys under `accounts/` (B-64).

Exit code 0 when the crawl finished or stopped at its budget or a limit, 1 when the login
failed (at the start, or while mocks were tried), 2 for a wrong use, 130 after Ctrl+C. After
Ctrl+C while mocks are tried, `explore --only-mocks` goes on with them.

## 8. Record a journey by hand: record

```
npx autoexplore record --name pay-and-transfer/paynow/mobile
npx autoexplore record --name services/edit-email --after services/open-your-details
```

A browser window opens, already logged in. Do the journey at your own speed; each step shows
in the terminal. Press Enter in the terminal (or close the window) to save. Ctrl+C ends
without saving. Then replay it once:
`npx autoexplore run journeys/manual/pay-and-transfer/paynow/mobile.yaml`.

| Flag | What it does |
|---|---|
| `--name <path>` | Record a journey and save it as `journeys/manual/<path>.yaml`. Use the same path as a generated journey to replace it |
| `--flow <path>` | Record a shared flow and save it as `journeys/<path>.yaml`, such as `common/login`. It does not log in first |
| `--after <journey or flow>` | Replay this first, then record from where it ends. A journey's steps are copied into the new file, so it runs alone |
| `--title <text>` | The title on the first line of the file. Default: made from the path, `mobile` becomes "Mobile" |

Give `--name` or `--flow`, not both. `--headless` is refused, because you click in the window.

Every step gets a `target:` line, checked on the page before it is written. Each new screen
gets `on screen` and `snapshot`. A value that is in `secrets.local.yaml` is written as its
name, such as `${login.password}`. Another password is written as a new name, such as
`${recorded.new-password}`, and the terminal tells you the line to add to the secrets file.
If the file exists already, the old one is kept beside it with `.bak` added.

**A box you must scroll before a button turns on.** Some pages, such as updated terms and
conditions after login, keep Accept off until a box of text has been scrolled to its end.
Record it the way you do it: scroll the box all the way down, then click Accept. The
recorder writes the scroll as its own step, because it saw Accept turn on:

```yaml
- on screen: Terms and conditions
  route: /termsAndConditions
- scroll to the bottom: Terms and conditions
- click: Accept
  target: testid=terms-accept
```

A replay scrolls the box to its end, then the click waits until Accept is on. With no
`target:` the step scrolls every box on the screen and the page; when the box has a test id,
the recorder writes it as the target. Scrolling that turns nothing on writes no step. In a
journey written by hand, add the same line before the click. If you forget, the failure of
the click says that a box on the screen is not scrolled to its end. `explore` does this by
itself on such a page. The sample bank shows such a page to the user `terms.user` (password
`Demo@1234`) after every login.

**Documents you must open before Continue turns on.** Some pages list documents, such as
terms in PDFs, with Unread or Read beside each, and keep Continue off until every one was
opened. Their titles are often links with no address: the page's own code opens the PDF in a
new tab. Record it the way you do it: click each title, then Continue. Each click is written,
and the PDF tab stays open for you to look at, behind the app's tab. With no test id, a
title is found by its place among the links of the page (`link[1]` there is the breadcrumb),
and then by its text:

```yaml
- on screen: Read these before you continue
  route: /savingsBonds
- click: General terms and conditions
  target:
    - main > link[2]
    - text=General terms and conditions
- click: Subscription terms and conditions
  target:
    - main > link[3]
    - text=Subscription terms and conditions
- click: Product information memo
  target:
    - main > link[4]
    - text=Product information memo
- click: Continue
  target: testid=bonds-continue
```

A replay clicks each title, closes the tab it opens at once without waiting for it to load,
and goes on in the app's tab; the report shows a remark on that step, not a warning. Then the
click on Continue waits until it is on. `explore` does this by itself: on a screen whose main
button is off, with no field, it clicks every link with no address once, and keeps the clicks
when the main button turned on. `do not click` lines with a title still apply. The do-not-click
lines `links that open a new tab` and `external links` never match such links, because they
have no address. The sample bank has such a page: Wealth, then Savings bonds (B-61).

**A dropdown that opens a dialog to pick from.** Some fields look like a dropdown, but
pressing them opens a dialog with a search box and groups that open and close, such as a
billing organisation. Record it the way you do it: press the field, search or open a group,
click the option. The recorder writes one step for all of that, on the field itself:

```yaml
- select: To
  target: select[1]
  search: Big TV Prepaid
```

A replay presses the field, types `Big TV Prepaid` into the dialog's search box, clicks the
option that reads exactly that (opening its group first if it is shut), and checks that the
dialog closed. Searching, opening groups and closing the dialog without a pick write
nothing. `option: 3` works too, counting every option of the dialog in page order. `explore`
fills such a field by itself. On the sample bank, the Biller field of Pay bills is one.

## 9. Replay journeys: run

```
npx autoexplore run journeys/manual/pay-and-transfer/paynow/mobile.yaml
npx autoexplore run journeys/generated/pay-and-transfer
npx autoexplore run --all --headless
npx autoexplore run --failed
npx autoexplore report
```

| Flag or value | What it does |
|---|---|
| `<file>` | Run one journey |
| `<folder>` | Run every journey in that folder and below |
| `--all` | Run everything under `journeys/` |
| `--tag <tag>` | Run the journeys carrying this tag, such as `negative` or `paynow` |
| `--failed` | Run again only what did not pass in the last run: failed, blocked, skipped or not reached |
| `--resume` | Continue a run that was paused, stopped or interrupted, from the next journey with no result |
| `--no-visual` | No Applitools for this run, even if it is switched on. Local screenshots are still taken |
| `--fresh-login` | Log in again for every journey. Slower, but each journey is fully separate |
| `--no-mocks` | Default data only, whatever a `run with:` line says |
| `--headless`, `--headed` | With or without a browser window (section 10) |

You must say what to run: a file, a folder, `--all`, `--tag`, `--failed` or `--resume`.

**What it skips.** `_retired/`, `_unverified/` and `_errors/` are skipped unless you name the
folder or file. Shared flows (`common/`) and guides are not journeys and are left out. A file
in `journeys/manual/` replaces the generated file with the same path, so only the manual one
runs.

**How a journey passes or fails.**

- It **passes** when every step passes. A step whose first target failed but a later one
  worked still passes; the report marks it as healed, with the file and line to update.
- It **fails** at the first step that fails: the element is not found, the wrong screen
  appears, a value is wrong. The journey stops there, a screenshot, a trace and the reason
  are saved, and the run moves to the next journey after logging in again.
- It is **blocked** when a shared flow it uses (the login) fails. After three blocked in a row
  the run stops and marks the rest **skipped**, so a broken login does not fail every journey
  one by one. Fix the flow, then `run --failed`.
- A journey file with a mistake is not run; it fails with "Journey file error" and the same
  message `lint` gives.
- A visual difference in Applitools never fails a journey, nor does an upload error. Both are
  listed in their own section of the report.

Ctrl+C once pauses after the current journey; twice stops at once. Exit code 0 when
everything passed, 1 when something failed, 2 when the setup is wrong, 130 when paused.

**The report.** Each run gets `reports/<run-id>/`, where the run id is the date and time it
started, such as `reports/2026-12-07-0930/`:

| File | What is in it |
|---|---|
| `index.html` | Totals, and for each journey the result, the failure reason, the failing step shown inside the journey, the last good step, a screenshot, healed steps, and visual differences in their own section. It opens offline |
| `results.json` | The same results, for programs |
| `pictures/<journey>/` | Every snapshot of the run, numbered in order |
| `failures/`, `traces/` | The screenshot and the Playwright trace of each failed journey |

`npx autoexplore report` opens the latest one (section 15).

**Mocks: the same journey with other answers.** A mock is another answer for a chosen API
call. AutoExplore gives it in its own browser only; every other call goes to the app's own mock
server.

1. In the config, set `mocks: e2e folder` to the front end's test folder.
2. `npx autoexplore mocks` drafts `mocks.yaml` from the team's tests.
3. Read `mocks.yaml`, and `reports/mocks-not-drafted.md` for the tests it could not draft.
4. `npx autoexplore explore --only-mocks` (or a normal `explore`) finds which journeys a mock
   belongs to and writes their `run with:` lines.
5. `npx autoexplore run`. In Jenkins, only `run`.

**What a mock brings.** When a mock shows something new, such as a button "Resume alerts",
`explore` clicks it and writes a journey for it, next to the journey it started from:
`<name>-with-<mock>-resume-alerts.yaml`.

- Those journeys take pictures only from the new button on.
- Error popups under a mock are not clicked.
- You have nothing extra to do. Look at the new files; to keep a change, copy the file to
  `journeys/manual/`.
- To switch this off, set `mocks: explore new things: no` in the config. (`skip: yes` on a mock
  switches the whole mock off.)
- The first `explore` after this update tries the mocks you already have once more.

The first run of anything always uses the app's own mock server. In Applitools, the test name
of a play with a mock ends with the mock's name. The full guide is in
[`docs/CLI_COMMANDS.md`](docs/CLI_COMMANDS.md), section 3.13.

## 10. Running with no window: --headless

`--headless` runs the browser in the background with no window. It suits long unattended
crawls and runs: it does not take over the screen and is usually a little faster.
`--headed` shows the window. With neither, the command follows `show window` in the config.

| Command | `--headless` |
|---|---|
| `explore` | Yes. Forms it cannot pass are parked (`--when-stuck park`) |
| `run` | Yes |
| `doctor` | Yes |
| `probe` | Yes, except with `--manual`, where you click in the window |
| `record`, `explore --resolve` | No: you click in the window |
| `init`, `mocks`, `lint`, `retarget`, `commands`, `report` | Not needed: they never open a browser |

The page has the same size in both modes (`window size`), so screenshots and Applitools
pictures are the same either way.

## 11. Every setting in the workspace files

Times are written as `300 ms`, `15 seconds` or `5 minutes`. Yes or no settings take `yes` or
`no`. A setting the tool does not know is refused with its line number and the closest known
name. The "init writes" values are those of a new workspace.

### autoexplore.config.yaml

| Setting | Possible values (init writes) | What it does |
|---|---|---|
| `app: base url` | An address starting with `http://` or `https://` (`http://localhost:3000`) | Where the app runs. Required |
| `app: login page` | A path starting with `/` (`/`) | The page where login starts. Required |
| `app: home page` | A path starting with `/` (`/accountsDashboard`) | The page the login ends on, and where `go-home` returns. Required |
| `app: back and reload log out` | yes, no (yes) | yes: after login the tool moves only by clicking, never by back, reload or a typed address. `doctor` says which is right |
| `browser: use` | chromium, chrome (chromium) | chromium: Playwright's own. chrome: the Google Chrome installed on the laptop |
| `browser: show window` | yes, no (yes) | no runs with no window. `--headless` and `--headed` override it per command |
| `browser: window size` | `<width> x <height>` (`1440 x 900`) | The page size, the same with or without a window, so pictures match |
| `browser: block other sites` | yes, no (yes) | Stops requests to hosts other than the app and localhost |
| `browser: allow sites` | A list of hosts, `*.example.com` allowed (`[]`) | Hosts let through even so |
| `test id attributes` | A list of attribute names (`[data-testid]`) | Which attributes count as test ids. The best kind of target |
| `targets: write fallbacks` | when weak, always (when weak) | when weak: extra targets are written only when the best one is not a test id, id or name |
| `timeouts: step` | A time (`15 seconds`) | How long a step waits for its element |
| `timeouts: first visit to an area` | A time (`10 seconds`; 60 seconds when left out) | A longer wait the first time an area's lazy-loaded code is loaded |
| `timeouts: settle quiet time` | A time (`300 ms`) | How long the page must be quiet before the next step |
| `busy indicators` | A list of targets (`[]`) | Extra "still loading" elements to wait for, such as `[testid=page-loader]` |
| `run: one at a time` | yes, no (yes) | Journeys always run one after another today |
| `run: reuse login across journeys` | yes, no (yes) | no logs in again for every journey, like `--fresh-login` |
| `run: save a trace on failure` | yes, no (yes) | A Playwright trace of a failed journey. It can hold page content and stays in `reports/` |
| `mocks: e2e folder` | A path from the workspace folder, or a full path (`''`) | The front end's test folder. Empty: no mocks |
| `mocks: constants file` | A file name (`constant.ts`) | The file in that folder with the API addresses and response codes |
| `mocks: try mocks on` | shortest journey, every journey (shortest journey) | Which journeys `explore` puts a mock on |
| `mocks: explore new things` | yes, no (yes) | `explore` clicks what is new with a mock and writes its journeys |
| `mocks: budget` | A time (`30 minutes`) | How long one `explore` may try mocks and click what they bring |
| `applitools: enabled` | yes, no (no) | Switches the Applitools upload on. Only `run` uploads |
| `applitools: mode` | ultrafast grid, classic (ultrafast grid) | Where the picture is made (section 13) |
| `applitools: browsers` | A list. Each entry is `<browser> <width> x <height>`, browser chrome, firefox, safari or edge (`chrome 1440 x 900`), or a phone or tablet and `portrait` or `landscape` (`iPhone XS portrait`, `iPad landscape`, `Pixel 5 portrait`; portrait when left out). `init` writes 12 entries (section 13); left out: `[chrome 1440 x 900]` | The browsers and devices the Ultrafast Grid draws each page in. Not used in classic |
| `applitools: server url` | An address (`https://eyesapi.applitools.com`) | The Applitools server. `APPLITOOLS_SERVER_URL` wins |
| `applitools: team` | One word (`playground`) | Picks the key in `~/.netrc` (`machine applitools.<team>`) when there is no `APPLITOOLS_API_KEY` |
| `applitools: platform` | One word (`Web`) | Ends every batch name, and the Platform property |
| `applitools: app name` | Text (`My app`) | The application name for journeys outside an area folder |
| `applitools: app names` | One line per area, such as `Pay & transfer: payOrTransfer` (`{}`) | The application name of each area. Without a line, the area's words in camelCase |
| `applitools: test names` | journey and screen, screen only (journey and screen) | Whether the test name starts with the journey's title |
| `applitools: environment name` | Text, or `''` (`''`) | The baseline environment name. Empty: the browser and size, like `chrome1440x900`. Only with one browser |
| `applitools: branch` | Text, or `''` (`''`) | An Applitools branch for the baselines. Empty: none |
| `applitools: batch name` | Text, or `''` (`''`) | Empty: one batch per journey, named after it. Set, such as `SG_ABC1_205`: the whole run goes into one batch of that name |
| `applitools: batch split` | no, area, application (`init` writes area; left out: no) | With `batch name` set: `area` gives each area its own batch, named `<batch name>_<area in camelCase>`, such as `SG_ABC1_205_payAndTransfer`; `application` gives each application its own, such as `SG_ABC1_205_payOrTransfer`. A journey outside an area folder goes into `<batch name>` alone. Does nothing while `batch name` is empty |
| `applitools: tags` | A map such as `Country: SG`, a list such as `[Country=SG, Release=R1]`, or one text such as `Country=SG; Release=R1` (`{}`) | Properties sent with every test, shown in Applitools. A tag named like a built-in property (`Platform`) replaces it |
| `applitools: match level` | Layout, Strict, Content, Ignore colors, Exact (Layout) | How strictly pictures are compared |
| `applitools: accessibility` | no, WCAG 2.1 AA, WCAG 2.1 AAA, WCAG 2.0 AA, WCAG 2.0 AAA (no; WCAG 2.1 AA when left out) | The accessibility check Applitools runs on each picture |
| `applitools: save new tests` | yes, no (yes) | A test with no baseline yet becomes the baseline |
| `applitools: at once` | 1 to 50 (`init` writes 15; left out: 5) | How many Ultrafast Grid tests are drawn at the same time |

### explore.seed.yaml

| Setting | Possible values (init writes) | What it does |
|---|---|---|
| `entry points` | A list of top menu items (`[Accounts, Pay & transfer, Wealth, Services]`) | The areas of the app. `--area` must name one of them |
| `do not click` | A list of: visible text (`Log out`), `route: <path>` (`route: /auth/logout`), `target: <target>`, `external links`, `links that open a new tab` | What the explorer never clicks. External and new-tab links are never clicked anyway |
| `dropdowns: pick one at random` | A list of field labels (`[From, To, Payee, Pay from]`) | Data lists: one option is enough, the rest give the same journey |
| `dropdowns: try every option` | A list of field labels (`[Choose a card]`) | Each option leads somewhere else, so each gets its own journey |
| `limits: steps per journey` | A whole number (25) | The longest journey it writes |
| `limits: options to try` | A whole number (10) | At most this many options of one dropdown |
| `limits: rows per list` | A whole number (1) | How many rows of a list or table it opens |
| `limits: total screens` | A whole number (600) | The crawl stops after this many screens |
| `when stuck` | ask, park (ask) | What to do with a form it cannot pass. `--when-stuck` overrides it |
| `ask timeout` | A time (`5 minutes`) | How long `ask` waits for you before parking the form |
| `verify new journeys` | yes, no (yes) | Replay each new or changed journey once before saving it |
| `otp` | Text (`"123456"`) | The one-time password to type |
| `upload file` | A path in the workspace (`fixtures/sample-upload.pdf`) | The file every upload field gets |
| `random seed` | A whole number (20261206) | Makes "pick one at random" pick the same each crawl |
| `error words` | A list of texts (Something went wrong, Try again later, Unable to, ...) | A dialog or page message with one of these marks an error screen |

### data-rules.yaml

A list under `rules:`. The first rule that fits a field wins: a rule for one field of one
screen first, then the `field looks like` rules in file order, then the tool's own few rules.

| Setting | Possible values (init writes) | What it does |
|---|---|---|
| `field looks like` | A list of words (`[amount, amt]`, `[mobile, phone]`, `[email]`) | Fits a field whose test id, name, id or English label holds one of the words |
| `use` | The value as a step writes it (`"25.00"`, `"+6581234567"`, `test.user@example.com`); for a dropdown or radio `value=OTH`; for a date `in 7 days`; a secret `${login.password}` | The value to fill in |
| `invalid` | A list of values (`["0", "-5", "abc", "999999999999"]`) | Wrong values for negative journeys, a later phase |
| `on screen` + `field` | A screen name and a field label (a commented example in the file) | A rule for one field of one screen. `explore` writes these when you help with a form |

### secrets.local.yaml

Never committed to git. A value here is used in journeys as `${...}`, and an environment
variable `AUTOEXPLORE_<NAME>` wins over it (`login.password` is read from
`AUTOEXPLORE_LOGIN_PASSWORD`).

| Setting | Possible values (init writes) | What it does |
|---|---|---|
| `login: username` | Text (`YOUR_USERNAME`) | The login name, used as `${login.username}` |
| `login: password` | Text (`YOUR_PASSWORD`) | The password, used as `${login.password}`. Masked in every log and report |
| Any other name | Text | Your own secrets, such as `recorded: new-password` that `record` asks you to add |

### .env (copied from .env.example)

Never committed to git. A value set in the terminal wins over the file. A line left at its
sample value is skipped.

| Setting | Possible values (.env.example has) | What it does |
|---|---|---|
| `APPLITOOLS_API_KEY` | The key (`YOUR_API_KEY`) | The Applitools API key. Without it, `~/.netrc` is tried |
| `APPLITOOLS_SERVER_URL` | An address (`SERVER_URL`) | A dedicated Applitools server. Without it, `server url` in the config |
| `APPLITOOLS_READ_API_KEY` | A key (`YOUR_API_KEY`) | Kept for the team's own scripts. AutoExplore does not use it today |
| `HTTPS_PROXY` | The proxy address (`PROXY_URL`) | The proxy uploads go through. Without it, none |
| `APPLITOOLS_PROXY_AUTH` | negotiate (negotiate) | The proxy login uses your Kerberos ticket (section 2) |

## 12. Every flag, and the commands it works with

| Flag | Works with | What it does |
|---|---|---|
| `--workspace <folder>` | every command except `commands` | The workspace to use instead of the folder you are in |
| `--headless` | `doctor`, `probe`, `explore`, `run` | No browser window |
| `--headed` | `doctor`, `probe`, `explore`, `run`, `record` | Show the browser window |
| `--help` | every command | Show the command's flags |
| `--details` | `doctor` | The full reason of a failed check; not for sharing |
| `--all` | `run` | Run everything |
| `--tag <tag>` | `run` | Run the journeys with this tag |
| `--failed` | `run` | Run what did not pass last time |
| `--resume` | `run`, `explore` | Continue a paused, stopped or interrupted run or crawl |
| `--no-visual` | `run` | No Applitools for this run |
| `--fresh-login` | `run` | Log in again for every journey |
| `--area <name>` | `explore` | Crawl one top menu item |
| `--budget <time>` | `explore` | Stop after this long |
| `--max-journeys <n>` | `explore` | Stop once this many journeys can be written |
| `--fresh` | `explore` | Forget the saved crawl and start over |
| `--when-stuck <ask or park>` | `explore` | Ask you about a form, or park it |
| `--resolve` | `explore` | Go through the parked forms with you |
| `--only-mocks` | `explore` | No crawl, only try mocks |
| `--no-mocks` | `explore`, `run` | Leave mocks out |
| `--name <path>` | `record` | Record a journey into `journeys/manual/` |
| `--flow <path>` | `record` | Record a shared flow, such as `common/login` |
| `--after <journey or flow>` | `record`, `probe` | Replay this first, then start from where it ends |
| `--title <text>` | `record` | The journey's title |
| `--manual` | `probe` | You click to the page, then press Enter |
| `--popups` | `probe` | Also open and describe each dropdown and date picker |
| `--only <kind>` | `probe` | Describe one kind of component, such as `date` |
| `--own-classes` | `probe` | Also list the app's own class names |
| `--out <file>` | `probe` | Where to save the report |
| `--from <target>`, `--to <target>` | `retarget` | The target to change, and what to write instead |
| `--dry-run` | `retarget` | Only list what would change |
| `--include-manual` | `retarget` | Also change `journeys/manual/` |
| `--write` | `commands` | Rewrite the command tables of `docs/YAML_COMMANDS.md` |
| `--run <id>` | `report` | The report of an earlier run |
| `--coverage` | `report` | The coverage report of the last crawl |
| `--worklist` | `report` | The test-id worklist |

## 13. Applitools: names, baselines, Ultrafast Grid and classic

Only `run` uploads, and only with `applitools: enabled: yes`. `explore`, `record`, `probe` and
`doctor` never upload. Every `snapshot` step saves a local screenshot first, then sends the
visual check. Set it up with section 2 (Kerberos), the `.env` and the config (section 11),
then `doctor`.

**How things are named.** One Applitools batch per journey (or one for the whole run when you
set `batch name`, or one per area or application with `batch split` as well), one
Applitools test per `snapshot` step.

| In Applitools | Made from | Example |
|---|---|---|
| Batch name | The journey's title (its first line, `journey:`), special characters removed, spaces as `_`, then `_<platform>`. With `batch name` set: that name, for one batch that holds the whole run. With `batch split: area` too: that name, `_` and the area in camelCase, one batch per area; with `batch split: application`, `_` and the application name | `Pay_to_cards_Web`, `SG_ABC1_205`, `SG_ABC1_205_payAndTransfer` |
| Sequence name | `autoExplore_` and the application name; with `batch name` set, `autoExplore_` and the platform; with `batch split` too, `autoExplore_` and the area or the application name | `autoExplore_payOrTransfer` |
| Application name | The journey's area (first folder under `generated/` or `manual/`) looked up in `app names`; else the area's words in camelCase; outside an area, `app name` | `payOrTransfer` |
| Test name | The journey's title and the snapshot's name, each in camelCase, joined by `_`; `2`, `3` for a repeat in one journey. With `test names: screen only`, the snapshot's name alone. A play with a mock adds `_` and the mock's name in camelCase at the end | `payToCards_transferResultPayNow`, `openCard_cardDetails_cardEmpty` |
| Baseline environment name | `environment name`, else the browser and size, or the device and its orientation | `chrome1440x900`, `iPhoneXS_portrait` |
| Branch | `branch`, when set | |
| Properties | `Platform` and `Application Name`, then your `tags`. A tag with the same name replaces the built-in one | `Web`, `payOrTransfer`, `Country=SG` |

The snapshot's name is the name written on the `snapshot` step, else the current screen's
name. camelCase: words are split at anything that is not a letter or a digit, the first word
is lower case, the others start with a capital.

**What you control.** The journey's title (first line of the file), the snapshot names
(`snapshot: <name>`), and in the config `team`, `app names`, `app name`, `platform`,
`test names`, `environment name`, `branch`, `batch name`, `batch split`, `tags`, `match level`,
`accessibility` and `save new tests`. For example, to follow a standard like
`[Country]_[ProjectCode]_[BuildNo]` for batches and `Key=Value` tags:

```yaml
applitools:
  app names:
    Pay & transfer: payOrTransfer
  branch: ABC1_R1
  batch name: SG_ABC1_205     # change the build number for each build
  batch split: area           # SG_ABC1_205_payAndTransfer, SG_ABC1_205_login, ... (B-60)
  tags:
    Country: SG
    Release: R1
```

Parts of a page that change on every run (a reference number, a time, a date) go under `ignore:` on the
`snapshot` step, or every run shows a difference.

**Baselines.** A baseline is the approved picture a test is compared with. Applitools finds it
by the application name, the test name, the baseline environment name and the branch. The
first run of a new test has none: with `save new tests: yes` that picture becomes the
baseline, and later runs are compared with it. You accept or reject differences in the
Applitools dashboard; an accepted picture becomes the new baseline. Changing a journey's
title, a snapshot's name, an `app names` line, `environment name` or `branch` makes a new
test with no baseline. A visual difference never fails the journey: the run report lists it
under "Visual differences" with a link to Applitools.

**Ultrafast Grid and classic.**

| | Ultrafast Grid (`mode: ultrafast grid`) | Classic (`mode: classic`) |
|---|---|---|
| What is uploaded | A snapshot of the page: its HTML, CSS and resources | The picture taken in the laptop's browser |
| Where the picture is made | On Applitools' servers, once per browser in `browsers` | On the laptop, at `window size` |
| Several browsers | Yes, each its own test and baseline environment | No, the laptop's browser only |
| Phones and tablets | Yes, such as `iPhone XS portrait`: drawn in Chrome set up as that device | No |
| When results come | Collected at the end of the run (or before a pause); the last line can take a minute | Also at the end of the run |

A baseline made in one mode should be compared in the same mode.

**Phones, tablets and the browser list.** `init` writes this list, with `at once: 15`:

```yaml
applitools:
  browsers:
    - chrome 1440 x 900
    - chrome 1280 x 720
    - chrome 768 x 1024
    - firefox 1440 x 900
    - firefox 1280 x 720
    - firefox 768 x 1024
    - edge 1440 x 900
    - edge 1280 x 720
    - edge 768 x 1024
    - iPad portrait
    - iPhone XS portrait
    - Pixel 5 portrait
  at once: 15
```

A device is any name in Applitools' device list, such as `iPhone XS`, `iPhone 11`,
`iPad Pro`, `Galaxy S20` or `Pixel 5`; a wrong name is refused with the closest one. The page
is drawn in Chrome set up as that device, not in Safari on a real iPhone. Layout written in
CSS adapts to the device; layout the app picks in JavaScript from the window width (a menu
that turns into a drawer) stays as it was on the laptop. Every `snapshot` step is sent once
for each entry, 12 times with this list, so a run takes longer than with one browser; shorten
the list for a quick run.

## 14. The workspace folders and what each is for

```
workspaces/my-bank/
  autoexplore.config.yaml   the app's settings
  explore.seed.yaml         hints for the explorer
  data-rules.yaml           sample values for form fields
  mocks.yaml                other answers for chosen API calls (only if you use mocks)
  secrets.local.yaml        the login (git-ignored)
  .env.example  .env        Applitools key, server, proxy (.env is git-ignored)
  .gitignore
  fixtures/                 the sample upload file
  journeys/
    common/                 shared flows: login.yaml, go-home.yaml
    generated/              written by explore, one folder per area
      _unverified/  _errors/  _retired/
    manual/                 yours: recorded or copied journeys
  guides/                   short waypoint lists (the guide command, not built yet)
  reports/                  run reports, coverage, stuck forms, test-id worklist, probe reports
  .autoexplore/             the tool's own memory (git-ignored)
```

| Folder | Why it matters |
|---|---|
| `journeys/common/` | The login and the way home. Every journey uses them, so if they break, everything is blocked. Record them first |
| `journeys/generated/` | What `explore` writes. It may rewrite these files on the next crawl, so do not edit them by hand |
| `journeys/generated/_unverified/` | Journeys whose first replay failed. Look at the reason in `coverage.md`. Not run |
| `journeys/generated/_errors/` | Journeys that end on an error screen. Not run |
| `journeys/generated/_retired/` | Journeys the last whole-app crawl could not reach any more. Not run |
| `journeys/manual/` | Yours. No tool ever writes here except `record`. A file here replaces the generated one with the same path |
| `guides/` | For the `guide` command, which is not built yet |
| `fixtures/` | The file every upload field gets |
| `reports/` | Everything to read: one folder per run, `coverage.md`, `stuck.md`, `testid-worklist.md`, `probe/`. Git keeps it without the runs' `pictures/`, `failures/` and `traces/`. The rest can still name screens, fields and buttons, so commit it only to a repository where the app's page text may go |
| `.autoexplore/` | The crawl's memory and the run history. Not for people, git-ignored. Delete it only to forget everything; `explore --fresh` is the gentler way |

## 15. probe, and the other commands

### probe

```
npx autoexplore probe --manual --popups
npx autoexplore probe --after pay-and-transfer/paynow/mobile --popups --only date
```

`probe` describes how one page is built and saves it as a small text file under
`reports/probe/`, with no visible text, no typed values, no test ids and no account data, so
it can be shared as a photo. Use it when a component does not behave, for example a date
picker that does not open: the report shows how the app's version differs from standard
Material UI, so the tool's handling can be corrected.

| Flag | What it does |
|---|---|
| `--manual` | A window opens, logged in. Click to the page, press Enter in the terminal |
| `--after <journey>` | Replay this journey by clicking, then describe where it ends. Works with `--headless` |
| `<route>` | Open the page by its address. Only for apps that do not log out when an address is typed |
| `--popups` | Also open each dropdown, autocomplete and date picker once, describe it, close it with Escape. Nothing is chosen |
| `--only <kind>` | Only one kind of component, such as `date` or `select` |
| `--own-classes` | Also list the app's own class names. Look at the file before sharing it |
| `--out <file>` | Where to save. Default: `reports/probe/<page>.txt`; a report of the same name is replaced |

### The other commands

| Command | What it does |
|---|---|
| `npx autoexplore mocks [folder...]` | Drafts `mocks.yaml` from the front end's tests. It only adds (section 9) |
| `npx autoexplore lint [paths]` | Checks journey files for mistakes without opening a browser: unknown commands, missing targets, a `${...}` with no value, broken indentation, a mock name in `run with:` that `mocks.yaml` does not have. With no path it checks `mocks.yaml` too. Use it after editing a file by hand |
| `npx autoexplore retarget --from <target> --to <target>` | After the developers rename a test id, changes it in every journey. Try `--dry-run` first. `journeys/manual/` only with `--include-manual` |
| `npx autoexplore commands` | Lists every word allowed in a journey file, with an example |
| `npx autoexplore report` | Opens the latest run report in your browser. `--run <id>`, `--coverage`, `--worklist` open the others. `AUTOEXPLORE_NO_OPEN=1` prints the path only |
| `npx autoexplore guide`, `npx autoexplore ui` | Not built yet: they say so and end with code 2 |

Every command ends with a code a script can read: 0 done and nothing wrong, 1 something was
found (a journey failed, `lint` found an error), 2 the setup is wrong, 130 stopped with
Ctrl+C.

## Other commands

These are for working on AutoExplore itself, from the AutoExplore folder.

| Command | What it does |
|---|---|
| `npm run check` | Type check, lint and unit tests |
| `npm run e2e` | The exit checks of Phases 2 to 5: drives the real `autoexplore` command against the sample bank, in English and Chinese. For the recorder and for help with a form a script plays the person. About an hour and a half. It starts its own copy of the sample bank on port 3210 |
| `npm run e2e:habits` | Small apps that behave like the bank app in ways found on the laptop. A few minutes |
| `npm run mock:e2e` | Drives a real Chrome through every flow of the sample bank, in English and Chinese |
| `npm run ground-truth` | Rebuilds the sample bank's answer key, `apps/mock-bank/GROUND_TRUTH.md` |
| `npm run mock:build` | Production build of the sample bank |

## Where things are

| Folder | What it holds |
|---|---|
| `CLAUDE.md` | The rules of the project and where to read more. Start here |
| `docs/` | Architecture, the journey language, the terminal commands, the plan, decisions, open questions, what is expected from a person |
| `packages/engine/` | The tool itself: `core`, `runner`, `explorer`, `recorder`, `report`, `visual`, `mocks` and `cli` |
| `apps/mock-bank/` | "Demo Bank", the sample app, and its answer key |
| `apps/control-center/` | The local web page over the tool. Built in a later phase |
| `workspaces/mock-bank/` | Settings and journeys for the sample bank |

Nothing in this project talks to a real bank. "Demo Bank" is invented, and so is all its data.
