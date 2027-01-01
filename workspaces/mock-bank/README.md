# Workspace for the sample bank

A workspace is the folder for one target app: its settings, starting hints, journeys, guides
and reports (`docs/ARCHITECTURE.md`, section 5). This one is for "Demo Bank" in
`apps/mock-bank`. It is the worked example to copy from, and the tool's own exit checks run
on it.

The workspace for the real bank app is a separate folder outside this project, made with
`autoexplore init`.

## Run it

Start the sample bank in one terminal (`npm run mock` in the `AutoExplore` folder). Then, in
this folder:

```
npx autoexplore doctor            # checks the setup and the login
npx autoexplore lint              # checks the journey files, no browser
npx autoexplore run --all         # replays the five journeys
npx autoexplore run journeys/manual/pay-and-transfer/paynow/mobile-happy.yaml
npx autoexplore report            # opens the result page of the last run
npx autoexplore explore --headless  # maps the sample bank by clicking: reports/coverage.md
npx autoexplore mocks               # drafts mocks.yaml from the sample bank's dev-tests
```

## What is here

| File or folder | What it is |
|---|---|
| `autoexplore.config.yaml` | Where the app is, which browser to use, timeouts. It names the sample bank's own loader under `busy indicators`, and the front end's tests under `mocks` (see below) |
| `secrets.local.yaml` | The login. For the sample bank it is public and committed (`docs/DECISIONS.md`, B-10). For a real app this file is never committed |
| `explore.seed.yaml`, `data-rules.yaml` | Starting hints for the explorer (entry points, what never to click, limits), read by `explore`; and sample values for filling forms, used from Phase 5 |
| `fixtures/sample-upload.pdf` | The file `upload` steps attach |
| `journeys/common/login.yaml` | The shared flow that logs in. The runner runs it once and reuses the login |
| `journeys/common/go-home.yaml` | The shared flow that clicks back to the home screen between journeys |
| `journeys/manual/` | Journeys written by people |
| `journeys/generated/` | Journeys written by the explorer. Empty until Phase 5, when it starts writing them |
| `guides/` | Waypoint lists for `autoexplore guide`. Empty until that is built |
| `reports/` | Made by `run`. One folder per run, and the test-id worklist. Not in git |
| `.autoexplore/` | The tool's own state, which makes pause and resume work. Not in git |

## Mocks

The config has this block:

```yaml
mocks:
  e2e folder: ../../apps/mock-bank/dev-tests
  try mocks on: shortest journey
```

`npx autoexplore mocks` reads the tests in that folder and drafts `mocks.yaml` here. No
`mocks.yaml` is shipped. The mocks change the Manage notifications page. After the draft, a
crawl tries them: `npx autoexplore explore`. With generated journeys there already,
`npx autoexplore explore --only-mocks` is enough. One test makes its data in code, so it is
listed in `reports/mocks-not-drafted.md`. The steps are in `docs/CLI_COMMANDS.md`,
section 3.13.

One mock, `notification-settings-paused`, shows that the alerts are paused, with a button
"Resume alerts". `explore` clicks it, confirms in the dialog, and writes a journey named
`...-with-notification-settings-paused-resume-alerts.yaml` (section 3.4).

## The five journeys

| Journey | What it shows |
|---|---|
| `pay-and-transfer/paynow/mobile-happy` | A tab, the sample bank's own dropdown picked by position, a one-time password in a dialog, and a snapshot that leaves out the greeting and the login time |
| `pay-and-transfer/own-account/tomorrow-happy` | A card with no test id found by its position, a dropdown picked by its value, and a date picker set to `tomorrow`. Its snapshots leave the date out, because it is another day on every run |
| `wealth/srs/contribute-happy` | An area that loads slowly behind the bank's own loader, reached through a link in the header |
| `services/change-password/neg-confirm-mismatch` | A negative journey: `expect error on` and `expect disabled`. It types `${login.password}`, so no trace is recorded for it |
| `services/notifications/bills-by-email-happy` | An accordion, a radio group picked by its untranslated value, and a stock Material UI Select |

Every step that touches an element has a `target:` line, and none of them uses visible text,
so the same files pass when the sample bank is shown in Chinese.

## Recording a journey of your own

With the sample bank running, from this folder:

```
npx autoexplore record --name trial/my-first-journey
```

A Chrome window opens, already logged in. Click through something. Each step shows up in the
terminal. Press Enter in the terminal when you are done. The file is saved as
`journeys/manual/trial/my-first-journey.yaml`, and
`npx autoexplore run journeys/manual/trial/my-first-journey.yaml` replays it.

The one-time password the sample bank accepts is `123456`. A password you type is never
written to the file: see `docs/CLI_COMMANDS.md`, section 3.6.
