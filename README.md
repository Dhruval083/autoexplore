# AutoExplore

A local tool, with no AI in it, that explores a React + Material UI web app running on
`localhost`, writes journeys as readable YAML files, and replays them later as regression
tests. The first target is a retail internet-banking app on `http://localhost:3000` that runs
on mock data.

**Status:** being built, phase by phase. Phases 1 to 3 are done: the sample bank, the part of
the tool that reads journey files and replays them (`autoexplore run`, `lint`, `doctor`,
`retarget`, `commands`, `init`, `report`), the recorder (`record`: you click, it writes the
journey) and `probe`, which describes how a page is built without any of its text. The
explorer, which finds journeys by itself, is Phases 4 and 5, and is built: `explore` maps
the app by clicking, fills forms by the data rules, writes the journeys it found, and asks
you when a form needs a person. See `docs/PLAN.md`.

## What you need

- Node 24 LTS (Node 22.12 or newer also works) and npm.
- Google Chrome. The sample workspace uses the Chrome that is installed, so nothing else is
  downloaded.

## Try it on the sample bank

In one terminal, start the sample bank and leave it running:

```
npm install
npm run mock
```

`npm install` may end with a note that the install script of `esbuild` was not run. That is
fine: the tool was checked from a clean install with that note showing.

In a second terminal, replay the five sample journeys:

```
cd workspaces/mock-bank
npx autoexplore doctor
npx autoexplore run --all
npx autoexplore report
```

`run` opens a Chrome window and works through the journeys. Add `--headless` to run with no
window. `report` opens the result page. To look at the sample bank yourself, open
`http://localhost:3000` and log in with `demo.user` and `Demo@1234`.

To record a journey of your own, with the sample bank still running:

```
npx autoexplore record --name trial/my-first-journey
```

A Chrome window opens, already logged in. Click through something, for example Pay &
transfer, then PayNow, fill the form and confirm (the one-time password is `123456`). Each
step shows up in the terminal. Press Enter in the terminal when you are done, then replay
what you recorded:

```
npx autoexplore run journeys/manual/trial/my-first-journey.yaml
```

And to see how a page is built, without any of its text:

```
npx autoexplore probe --manual --popups
```

Click to the page you want described, press Enter in the terminal, and read the file it
names under `reports/probe/`.

And to let the tool find journeys by itself:

```
npx autoexplore explore --headless
```

It clicks through every screen, fills each form by the data rules (`data-rules.yaml`), and
writes one journey file per path it completed to `journeys/generated/`, after replaying each
new one once. It also writes `reports/coverage.md` (screens, white pages, forms, journeys,
what it did not click), `reports/stuck.md` (forms it could not pass) and
`reports/testid-worklist.md`. Ctrl+C pauses it; `--resume` continues. Without `--headless`
it asks you, in the browser window, to fill a form it cannot pass; `--resolve` does the same
later for the forms it parked. Then replay them all with
`npx autoexplore run journeys/generated --headless`.

More about each command: `docs/CLI_COMMANDS.md`. The words used in journey files:
`docs/YAML_COMMANDS.md`. The sample journeys: `workspaces/mock-bank/README.md`.

## Other commands

| Command | What it does |
|---|---|
| `npm run check` | Type check, lint and unit tests |
| `npm run e2e` | The exit checks of Phases 2 to 5: drives the real `autoexplore` command against the sample bank, in English and Chinese. For the recorder and for help with a form a script plays the person. About an hour and a half. It starts its own copy of the sample bank on port 3210 |
| `npm run mock:e2e` | Drives a real Chrome through every flow of the sample bank, in English and Chinese |
| `npm run ground-truth` | Rebuilds the sample bank's answer key, `apps/mock-bank/GROUND_TRUTH.md` |
| `npm run mock:build` | Production build of the sample bank |

## Where things are

| Folder | What it holds |
|---|---|
| `CLAUDE.md` | The rules of the project and where to read more. Start here |
| `docs/` | Architecture, the journey language, the terminal commands, the plan, decisions, open questions, what is expected from a person |
| `packages/engine/` | The tool itself. Built so far: `core`, `runner`, `report`, `visual` (local screenshots) and `cli` |
| `apps/mock-bank/` | "Demo Bank", the sample app, and its answer key |
| `apps/control-center/` | The local web page over the tool. Built in a later phase |
| `workspaces/mock-bank/` | Settings and journeys for the sample bank |

Nothing in this project talks to a real bank. "Demo Bank" is invented, and so is all its data.
