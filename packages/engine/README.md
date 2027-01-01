# Engine

The tool itself, as one package with ten modules under `src/`. Code arrives phase by phase
(see `docs/PLAN.md`).

| Module | What it holds | State |
|---|---|---|
| `core` | Journey files (reading, checking, retargeting, writing), the command registry, targets and which of them a step gets, the scripts that run inside the page, Material UI adapters, settle, config and secrets | Built in Phase 2. The journey writer, the target ladder and the probe script in Phase 3 |
| `mocks` | Reads `mocks.yaml`, the front end's `constant.ts` and its JSON answers, drafts `mocks.yaml` from the team's tests, and matches address patterns. Uses the TypeScript parser and runs nothing | Built (B-65) |
| `runner` | Replays journeys, keeps the login session, classifies failures, keeps run state, `doctor`, `probe` | Built in Phase 2. `probe` in Phase 3 |
| `report` | HTML run report, `results.json`, test-id worklist | Built in Phase 2. The crawl writes its own coverage report (`explorer/coverage.ts`) |
| `visual` | Screenshots behind a small provider interface | Local screenshots built in Phase 2. Applitools in Phase 9 |
| `cli` | The `autoexplore` commands | `init`, `doctor`, `run`, `lint`, `retarget`, `commands`, `report` built in Phase 2. `record` and `probe` in Phase 3. `explore` in Phase 4. `mocks` with B-65 |
| `recorder` | Saves a journey from clicks made by hand: the listener inside the page, the step builder, the recording session, saving | Built in Phase 3 |
| `explorer` | Crawls the app by clicking, keeps the screen graph and its saved state, writes the coverage report; writes journeys from Phase 5 | Step 1 (moving between screens) built in Phase 4. Forms and journeys in Phase 5 |
| `guide` | Expands a list of waypoints into a journey | Phase 7 |
| `server` | Local API for the control center | Phase 8 |

## Folders

| Folder | What it holds |
|---|---|
| `bin/autoexplore.js` | What `npx autoexplore` starts. It loads the TypeScript source directly, so there is no build step |
| `src/core/yaml/` | Reading a journey file with line numbers, the checks of `lint`, `retarget`, and `write.ts`, which every tool uses to write a journey file |
| `src/core/commands/` | One file per journey command, the registry, and the generator of the help page |
| `src/core/selectors/` | The target grammar, the resolver that tries a step's targets in order, and `ladder.ts`, which chooses the targets written on a step |
| `src/core/inpage/` | The scripts injected into the page. `script.ts` finds elements, works out their kind and watches for quiet. `ladder.ts` offers the targets and the label of an element. `probe.ts` describes how the page is built. None returns page text to a report |
| `src/core/adapters/` | How to click, type, choose, check, pick a date and upload on Material UI components |
| `src/core/settle/` | Waiting until the page is ready, and blank page detection |
| `src/core/config/` | The settings file, `${...}` values and secrets, workspace folders, `init` |
| `src/mocks/` | Mocks (docs/ARCHITECTURE.md, section 18). `file.ts` reads `mocks.yaml`, `constants.ts` reads `constant.ts`, `book.ts` puts a mock together, `answer.ts` makes the body of an answer, `glob.ts` matches address patterns, `draft/` drafts from the team's tests. It imports only `core` |
| `src/explorer/mocks/` | The mock pass of `explore`: `pass.ts` tries each mock on the journeys that make its call, `ending.ts` plans the journey to where a mock leads, `state.ts` remembers what was tried. For what a mock brings (B-66): `known.ts` says what is new, `explore.ts` crawls it, `found.ts` writes its journeys |
| `src/recorder/` | `inpage.ts` hears what the person does and sends one message per action. `steps.ts` turns the messages into steps (plain logic, unit tested). `session.ts` connects the two. `save.ts` writes the file |
| `src/runner/probe.ts`, `probe-report.ts` | `probe`: opening the popups, and the text report with its numbered lines |
| `src/explorer/` | The crawl (docs/ARCHITECTURE.md, 7.13). `actions/inpage.ts` lists what can be clicked on a screen, `actions/rules.ts` applies the do-not-click list, `graph/` holds the screen graph (fingerprints, recording what was seen, the next action, the saved state), `crawl.ts` is the loop, `coverage.ts` writes the reports |
| `test/` | Unit tests (`npm test`). No browser needed |
| `e2e/` | The exit checks that need a browser (`npm run e2e`, checks A to Y) and their fixture journeys |
| `e2e/drivers/` | Scripts that play a person for the recorder's checks: they click and type in the recorder's own browser window. Run one by hand with `AUTOEXPLORE_RECORD_DRIVER=<file> npx autoexplore record --name trial/x` |

## Adding a journey command

1. Add a file in `src/core/commands/` that exports a `CommandDef`: its name, the detail lines
   it takes, whether it needs a target, its row for the help page, and what it does.
2. Add it to the list in `src/core/commands/registry.ts`.
3. Run `npx autoexplore commands --write` to put it into `docs/YAML_COMMANDS.md`.

The parser, `lint`, the help page and "did you mean" all read the registry, so nothing else
has to change.

## Who may import whom

`boundaries.config.js` holds the table. The lint rule in the root `eslint.config.js` is built
from it, and `test/boundaries.test.ts` checks every import against it. The most important
line: the runner never imports the explorer, so the runner works with the explorer deleted.

To change a boundary, change the table, then `docs/ARCHITECTURE.md` section 2.
