# Decisions

Two lists. **Decided** items were stated or confirmed by the owner during the brainstorm
(4 to 6 Dec 2026) and the review of this plan (7 Dec 2026, D-23 onwards). **Proposed** items are the planner's recommendations and need the owner's
yes before they are treated as fixed. When a proposed item is accepted, move it to Decided
with the date. Never change a Decided item without asking the owner.

## Decided by the owner

| # | Decision | Notes |
|---|---|---|
| D-01 | TypeScript on Playwright | Chosen on technical merit: the explorer's in-page code must be JavaScript anyway, and Playwright is TypeScript-first. The team already using Playwright is a bonus. Full reasoning in ARCHITECTURE section 3 |
| D-02 | Journeys are YAML, readable and editable by non-technical people. No JSON for people | |
| D-03 | No AI, local or cloud. Fully local tool | Enterprise data |
| D-04 | Target priority: test id, then id or name, then role and structure, then visible text as the last resort when nothing else works | App is multilingual through a toggle; translation keys are not in the DOM. Changed by the owner on 6 Dec 2026: the first version said "never visible text". Details of the text tier are in P-19 |
| D-05 | Separate explorer, runner, recorder and guide compiler, with a local control center over a CLI | Runner works without the explorer |
| D-06 | One file per journey, in subfolders by area under `generated/`. `common/` for shared flows. `manual/` for recorded and guided journeys | `manual/` is never overwritten, and wins over `generated/` on the same path |
| D-07 | Every journey starts with `use: common/login` and replays alone | |
| D-08 | Journeys run one by one, never in parallel. Laptop only for now, CI kept possible | |
| D-09 | The explorer places a `snapshot` step at each screen change. Only the runner takes the screenshot and the Applitools snapshot, in whatever language localhost shows, and not on blank pages | |
| D-10 | Applitools is allowed | Bank has an enterprise subscription |
| D-11 | Pages without mock data render fully white: detect, skip, list in a report | |
| D-12 | Dropdowns: try each option once, keep a separate journey only when it changes the screen or fields. For payee or pay-from style dropdowns pick one at random | |
| D-13 | Negative journeys are generated as separate files | The 1,500 to 2,000 target counts positive and negative together |
| D-14 | One configured sample file is used for every upload field | No new tabs and no session timeouts in the app |
| D-15 | Run report shows pass or fail per journey, the failure reason and a screenshot | |
| D-16 | Human help: a seed file up front, then a stuck queue resolved through the recorder and saved as reusable rules | Goal is about 5% human effort |
| D-17 | Guided flow is a structured waypoint file, not free sentences. Recorder is built first | Free sentences would need AI |
| D-18 | A help page lists every YAML command, generated from the command definitions | |
| D-19 | Development happens against a sample React + Material UI bank built for this project. Code goes to GitHub and the owner runs it on the bank machine | |
| D-20 | Mock deletes are treated as soft. No data reset between journeys | Owner is not fully sure; see risk R-05 |
| D-21 | The mock runs as a full-access user; all features are visible | |
| D-22 | The app is React Router with micro-frontends through module federation on one port | Confirmed on the live login page |
| D-23 | Every command that opens a browser can run headless, with no window, through a flag: `explore`, `run`, `guide`, `probe`, `doctor` | Asked for by the owner on 7 Dec 2026. `--headless` and `--headed` flags, a config default, and a switch in the control center. `record` is the exception because a person clicks in it. Detail in ARCHITECTURE 14.1 and CLI_COMMANDS |
| D-24 | Links with `target="_blank"` are skipped for now | Stated by the owner on 7 Dec 2026. Never clicked; listed in the coverage report as "new-tab links skipped". May be revisited later |
| D-25 | Every step carries its own target. There is no shared per-screen file of targets | Chosen by the owner on 7 Dec 2026 (Option B of the old question Q-01, replacing proposal P-01). `click: Next` is followed by `target: testid=paynow-next`. Each journey file holds everything the runner needs. The known cost: a renamed test id must be changed in every journey that uses it (risk R-16), which the `retarget` command handles (D-43). Detail in ARCHITECTURE 6.1 |
| D-26 | The code stays in the local `AutoExplore` folder for now. The GitHub push starts once the initial code is done | Stated by the owner on 7 Dec 2026. No repository is created and nothing is pushed until the owner says so. Ask again at that point where to push |
| D-27 | Maestro is ignored | Stated by the owner on 7 Dec 2026. The "Maestro AutoExplore Control" tab in the photos was an earlier experiment, tried because Maestro uses YAML. There is no prototype to build on and the YAML does not follow Maestro's |
| D-28 | The tool targets Node 24 LTS or newer | The bank machine has Node 24 LTS or newer (owner, 7 Dec 2026). Whether it can download Playwright's browser is still open (Q-04) |
| D-29 | Exploring and the first runs are in English only. The language toggle sits before login | Stated by the owner on 7 Dec 2026. Replaces proposal P-07. A later second-language run would switch the language inside a variant of the login flow. The live login page viewed on 6 Dec had no toggle in its DOM, so its exact place is confirmed when a second language is needed |
| D-30 | The owner may share the `probe` report as a screenshot or a photo | Stated by the owner on 7 Dec 2026. The report is therefore built to be read from a picture: a one-screen summary first, short numbered lines, and an option to limit it to one component (P-16) |
| D-31 | The repeating date-and-time watermark in the photos is drawn by the laptop's security software, not by the app | Stated by the owner on 7 Dec 2026. It is not part of the page, so it should not appear in screenshots taken by the browser. Confirm at Checkpoint A |
| D-32 | A visual difference does not fail a journey. It is listed separately as a "visual difference" | Stated by the owner on 7 Dec 2026. The comparison happens only in the runner (hard rule 9): the explorer only writes `snapshot` steps |
| D-33 | The fingerprint and "security guard" scripts seen on the live login page cause no trouble for an automated browser on localhost | Confirmed by the owner on 7 Dec 2026. `doctor` still reports whether they are loaded |
| D-34 | "Cancel" and "go back" paths are not turned into journeys for now | Stated by the owner on 7 Dec 2026. Only forward paths become journeys. Closing the OTP dialog or pressing Go back on a review screen is not a journey |
| D-35 | On a white page the tool never simulates browser back or refresh, because that logs the session out | Stated by the owner on 7 Dec 2026. Design consequence: after login the tool moves only by clicking, and recovers from a white page with a fresh login. The owner later confirmed that this holds everywhere in the app (D-42). Detail in ARCHITECTURE 6.6 and 6.7 |
| D-36 | One login may be reused across the journeys of a run | Stated by the owner on 7 Dec 2026. Replaces proposal P-10. `use: common/login` means "make sure I am logged in": the runner logs in once, returns to the home screen between journeys by clicking, and logs in again after a failure, a white page, or when one journey is run alone. `--fresh-login` forces a login per journey. Every journey must still be able to run alone (D-07). Detail in ARCHITECTURE 8 |
| D-37 | The real app has about 300 to 400 screens | Owner's estimate on 7 Dec 2026. Used to set crawl limits (default cap 600 screens) and to judge coverage at Checkpoint B |
| D-38 | The bank's components are not stock Material UI components | Confirmed by the owner on 7 Dec 2026. `doctor` gives a first summary of which component kinds the tool recognises; `probe` gives the detail; adapters are corrected after Checkpoint A |
| D-39 | When the explorer cannot pass a form, a person is asked to help at that moment so the crawl does not stall | Asked for by the owner on 7 Dec 2026. Two modes: `ask` (stop at the form, alert the person, wait up to a time limit, then park it) and `park` (queue it and continue). Each form needs help only once. Detail in ARCHITECTURE 7.10 |
| D-40 | Waiting for slow and lazy-loaded pages is built in and adjustable | Asked for by the owner on 7 Dec 2026. Automatic wait-until-quiet after every step, a longer limit for the first visit to each area, a configurable list of the app's own loading indicators, a `timeout:` line on any step, and the commands `wait for:`, `wait until gone:` and `wait:`. Detail in ARCHITECTURE 6.5 |
| D-41 | Applitools checkpoints use the Ultrafast Grid: the tool uploads a DOM snapshot of the page and Applitools draws it on its servers | Stated by the owner as the expected way on 7 Dec 2026, replacing the classic-only proposal. It is a config setting (`applitools: mode`), with classic still available. The upload then holds the page's HTML, CSS and resources, not only a picture. The owner confirms with the Q-09 details that the team's existing tests work this way. Checked against the Applitools documentation on 7 Dec 2026: https://applitools.com/docs/eyes/concepts/test-execution/ultrafast-grid |
| D-42 | Browser back, refresh and a typed address each log the session out, everywhere in the app after login, not only on white pages | Confirmed by the owner on 7 Dec 2026 (answer to Q-15). After login the tool moves only by clicking. A page cannot be opened by its address, so on the bank app `probe` is used as `probe --after <journey>` or `probe --manual`, never `probe <route>` |
| D-43 | A `retarget` command changes one target in every journey that uses it | Accepted by the owner on 7 Dec 2026 (was proposal P-21). Follows from D-25: a target is repeated in every journey that touches the element, so a renamed test id would otherwise mean editing many files by hand. `autoexplore retarget --from testid=old-name --to testid=new-name` changes all journeys under `generated/` and `common/` in one go. It lists the matching lines in `manual/` without changing them unless `--include-manual` is given. `--dry-run` only shows what would change |

| D-44 | Phase 4 was written before the owner's Checkpoint A trial, and is held until the trial's results are in | The owner's "okay please continue" after Phase 3 was read as a go-ahead for Phase 4. On 7 Dec 2026 the owner said they expected the build to wait for their Checkpoint A results. Phase 4's code stays in the project files only: not on the laptop, not on GitHub. No new phase work starts until the results are in. Then what the trial finds is fixed first, Phase 4 is adjusted to it, and only then is Phase 4 finished and copied. Lesson: when an answer could mean "go on" or "wait", ask |
| D-45 | Opus 5.6, at high effort, does the planning, the architecture, the design, the code and the debugging. Sonnet 5.6, at medium effort, runs every test: `npm run check` (type check, lint, unit tests), the exit checks, and crawls of the sample bank that confirm a result; it also checks written code and updates the docs and the tests. Haiku 5.5, at medium effort, does file copying (to the project files or the laptop), pushes to GitHub, and other small chores. Opus runs no tests, type checks or lint itself | Standing rule from the owner, 7 Dec 2026, to save tokens, made more precise the same day and restated firmly that evening: keep it for the whole project, without reminders. A thread runs on Opus and hands work out through helpers (the Agent tool with `model: sonnet` or `model: haiku` and `effort: medium`), or asks the coordinator for a Sonnet test thread. How to hand work over is in `CLAUDE.md`. Changed by the owner on 30 Dec 2026: until then it was Opus 5.5 with no effort named and Sonnet 5.5, and file writing was Haiku's |
| D-46 | The code is on GitHub at `github.com/Dhruval083/autoexplore`, branch `main`. Phase 3 was pushed there on 7 Dec 2026, before Phase 4 was copied to the laptop. Later pushes happen when the owner asks | The owner created the repository and asked for the push, 7 Dec 2026; it was done by a Haiku thread at medium effort (D-45). This settles the question D-26 left open. The laptop folder is now a git clone, so copies to it leave `.git/` alone |
| D-47 | The bank app on localhost runs on a mock server: nothing leaves the laptop, and changes are not saved (deletes, transfers, profile edits, a new password). Its do-not-click list is the default one: Log out, `route: /auth/logout`, external links and links that open a new tab. Delete, Confirm, Submit, the Your details edits and Change password stay clickable | The owner's answers to Q-16 and Q-17, 8 Dec 2026: "everything it does stay local, no issue on executing delete steps", and a changed password or detail is not kept because the server runs on mock data. So these flows are journeys worth having, and journeys cannot change the data other journeys see (R-05). The list and what it leaves out are in `docs/SITE_NOTES.md` section 7 |
| D-48 | Threads read `docs/ARCHITECTURE.md` by section instead of whole. Everyone reads sections 1, 2 and 4, then the sections that `CLAUDE.md` lists for the work. The whole file is read when a change crosses several parts, or when the right section is not clear | Owner, 30 Dec 2026. The file is about 120 KB and every thread read all of it at the start. The owner asked what happens if a thread misses a detail: that is why the last rule is there, and why a section is read whole and its pointers to other sections are followed |
| D-49 | Mocks: AutoExplore answers chosen API calls in its own browser with the front-end team's own JSON files, so one page is checked with several answers (empty, zero, error, another layout). The mocks are listed by name in `mocks.yaml`, drafted from the team's tests by `autoexplore mocks`. The first run of any area, and any fresh run, always uses the app's own mock server, with no call answered by the tool; mocks come only afterwards, on journeys that make the call. `explore` finds by itself which journeys a mock belongs to and writes `run with:`. By default a mock is used on the shortest journey; `every journey` can be set for all mocks or for one. Each mock is played in its own run with its own Applitools name. A mock the API of which is an error is a normal journey. One mock at a time. No country logic. Part 1 (mocks on known journeys, B-65) was approved on 30 Dec 2026 and Part 2 (exploring the new buttons and screens a mock brings, B-66) on 31 Dec 2026; the explore of login mocks is an idea for later | Owner, 23, 30 and 31 Dec 2026. The team already keeps these files and swaps answers in the browser with Playwright, so the mock server, which holds only one answer per call, stays as it is. The owner also decided to keep the server's default data positive |

## Proposed by the planner, accepted with the plan

**The owner approved the plan on 7 Dec 2026 after reviewing every document.** The items below
were proposals at that time and are now treated as accepted as written. They stay in this
list, and not in the table above, so it remains clear that they are the planner's design
choices and not something the owner asked for word for word. The owner can still change any
of them.

P-01 (targets in a per-screen catalog), P-07 (explore in English), P-10 (a fresh login for
every journey) and P-21 (the `retarget` command) are no longer in this list. The owner decided
them: see D-25, D-29, D-36 and D-43. Their numbers are not reused.

### P-02 Locator ladder with reported healing

A step's `target:` line holds one target, or a short list tried in order. The explorer writes
a single target when it is a test id, an `id` or a `name`. When the best target is weaker
(structure, or visible text), it writes up to three, best first. If the first fails and a later
one works, the step passes and the report says "healed", with the file and line to update.
Rule-based, no AI. Alternative: fail at once on the first target; stricter but noisier while
test ids are still being added.

### P-03 Own executor on the Playwright library, not the Playwright Test runner

Explorer and recorder need the library API anyway, and one engine keeps behaviour identical in
all tools. We keep traces on failure and add JUnit output for CI later. Alternative: generate
Playwright Test cases from YAML; gives sharding and reporters for free but splits the engine.

### P-04 Custom recorder instead of Playwright's code generator

Playwright's recorder puts text and accessible-name locators first. D-04 puts text last.

### P-05 Random dropdown picks are frozen into the journey

The explorer picks at random with a fixed seed and writes the chosen position (`option: 2`).
Replays are then repeatable and visual baselines stay stable. `option: random` exists for
people who want a fresh pick each run.

### P-06 Dates are relative

`today`, `tomorrow`, `in 7 days`. A fixed date would start failing once it is in the past.

### P-08 A negative journey is saved only when the app visibly rejects the input

If the mock accepts bad input, it is listed as a finding. Otherwise the suite would contain
journeys that fail from day one.

### P-09 Every generated journey is replayed once before it is saved

Why: while exploring, the tool reaches a screen after doing many other things in the same
session. A path it writes down may work only because of something done earlier in the crawl,
such as a payee it added, or a dropdown that remembered a choice. Saved as it is, that journey
would fail the first time it is run alone, with no clue why.

- Right after a journey is written, it is run once from a fresh login, even though normal
  runs reuse one login (D-36). That proves the journey works alone.
- Pass: it is saved under `generated/`. Fail: it is saved under `generated/_unverified/` with
  the reason, so the main set holds only journeys known to work.
- The extra visit also shows which parts of a page change on every visit (reference number,
  time), which become `ignore:` lines for the visual check.
- Cost: the first crawl takes roughly twice as long. Regression runs are not slowed down.
  `verify new journeys: no` in the seed switches it off for a faster crawl.

### P-11 Applitools: one test per journey, one batch per run

**Replaced by B-46 (10 Dec 2026): one batch per journey, one test per `snapshot`, to the team's
standard.** Kept below for the history.

- The mode is no longer part of this proposal. The owner expects Ultrafast Grid checkpoints
  (D-41), so that is the default and classic is a setting. The first version of this plan
  proposed classic only.
- Volume: every journey passes through the dashboard and a hub page, so 2,000 journeys send
  roughly 10,000 checkpoints per full run, most of them repeats. Option to add: capture each
  distinct screen state once per run and store baselines per screen instead of per journey.
- Owner's view on 7 Dec 2026: keep it per journey, so each positive and each negative journey
  is its own Applitools test, and go according to the Applitools quota. The owner will confirm
  the quota later (Q-10). Per-screen capture is added only if the quota requires it.
- In Ultrafast Grid mode every browser and size listed in the config multiplies the number of
  checkpoints, so the default is one: Chrome at the configured window size.
- A visual difference never fails the journey; it is listed separately (D-32).

### P-12 Mock bank: neutral branding, lazy routes first

"Demo Bank" name and plain styling, no real bank's logo. Areas are lazy-loaded with a delay to
imitate micro-frontends. Real module federation in the mock is optional later work.

### P-13 Repository shape

npm workspaces: `packages/engine` (one package, modules by folder), `apps/control-center`,
`apps/mock-bank`, plus `workspaces/mock-bank`. The bank app's workspace is a separate folder
outside this repository.

### P-14 Machine state is JSON under `.autoexplore/`

Explore graph and run history are not meant for people, so D-02 does not apply to them.

### P-15 Read React props to find click handlers

`__reactProps$…` on DOM nodes reveals `onClick` on plain `div` cards. Optional extra tier:
component names and keys in dev builds. Needs a check on the real app at Checkpoint A.

### P-16 `probe` command

Writes a text-free structural report of a page so adapter problems on the bank machine can be
diagnosed without any page content. The owner shares it as a screenshot or a photo (D-30), so
the report opens with a summary that fits one screen, uses short numbered lines, and can be
limited to one component with `--only`. Because a page cannot be opened by its address on the
bank app (D-42), `probe` reaches the page by replaying a journey (`--after`) or by letting a
person click there (`--manual`).

### P-17 Tool name `autoexplore`

Matches the project folder. There is no earlier prototype or name to follow (D-27).

### P-18 Text-only YAML values

Journey files are parsed so that `25.00`, `+6581234567` and `yes` stay exactly as typed.

### P-19 How the visible-text tier behaves (detail of D-04)

- `text=...` is the last rung of the locator ladder, below structure.
- When writing: explorer and recorder make `text=` a step's main target only when no
  text-free target finds the element uniquely and repeatably. When the best target is
  structural, the text seen is added as the last entry of that step's `target:` list. When the
  best target is a test id, an `id` or a `name`, no text target is written.
- When replaying: the runner tries text only after every text-free target has failed. It must
  match exactly one element of the same kind. A step that passes this way is reported as
  "healed by text".
- Cost: a text target works only in the language it was recorded in. Such elements are
  listed first in the test-id worklist, and `lint` warns about them.
- Placeholder, `aria-label` and `title` are still never used.
- Screen fingerprints and the `route:` check of `on screen` stay text-free, so screens are
  still recognized in every language.

### P-20 Runs and crawls pause and resume from where they stopped

Asked about by the owner on 7 Dec 2026. Results are saved after every journey. Pause lets the
current journey finish; resume continues with the first journey that has no result. A journey
cut off midway restarts from its own first step. A resumed run keeps one report and one
Applitools batch. Detail in ARCHITECTURE 8.1.

### P-22 Options with the same screen shape are grouped, and every such decision is reported

Answers the owner's question of 7 Dec 2026 on telling real journeys from mere options. Each
tab, dropdown option and radio is tried once and the shape of the screen is compared (fields
and buttons present, no text, no values). Same shape means it is only a value: no extra
journey. Options with the same new shape are grouped into one journey. The coverage report
lists each decision ("Purpose: 12 options, 2 shapes, 2 journeys") and the seed can overrule
it. Detail in ARCHITECTURE 7.6.

### P-23 A shared flow `common/go-home` returns to the home screen between journeys

Follows from D-35 and D-36. Since the tool may not type an address after login, it needs a
click that leads home: normally the first item of the top menu. Recorded once per app, like
the login flow. If it fails, the runner falls back to a fresh login.

## Decided while building

Choices made by the builder during a phase. Each one follows from the approved plan or fills
in a detail the plan left open. The owner can change any of them. Numbers start with B.

### B-01 Exact versions, and which major versions (Phase 1)

Every dependency is pinned to an exact version, so the laptop, the bank machine and the build
container install the same thing. The versions are listed in ARCHITECTURE section 3.
The sample bank stays on React 18, React Router 7 and Material UI 6 because the real app runs
those; newer major versions exist and were not used. The tools (TypeScript, ESLint, Vitest,
Vite, Playwright) are the newest stable versions that work together: TypeScript is 6.0
because `typescript-eslint` does not support 7 yet.

### B-02 One table for the module boundaries (Phase 1)

`packages/engine/boundaries.config.js` says which engine module may import which. The lint
rule is built from it, and a test reads every import and checks the same table. `report` and
`visual` may import only `core`; `server` may import everything except `cli`. The first plan
listed these three only in the picture, not in the table.

### B-03 The sample bank is built from two lists, and so is its answer key (Phase 1)

`src/app/screens.ts` lists every screen and `src/app/flows.ts` lists every journey and rule.
The routes come from the first list. `GROUND_TRUTH.md` is generated from both. Tests fail
when the file is stale, when a listed screen has no page, and when a "bad value" in the answer
key is not rejected by the real rule with the stated message. Why: an answer key typed by hand
drifts away from the app, and then the explorer is measured against something untrue.

### B-04 Three loading behaviours in the sample bank, and one more settle condition (Phase 1)

While building, the first slow page showed no loader at all: the address changed and the old
page stayed for 2.5 seconds. That is how React Router 7 behaves with lazily loaded pages, and
the real app uses the same router. So the sample bank now has all three cases on purpose:
Pay & transfer shows a Material UI spinner, Wealth shows the bank's own loader with no role,
and Accounts, Services and Profile show nothing while they load. And settle gets one more
condition, to be built in Phase 2: after an action that changed the address, the page content
must have changed too before the page counts as ready (ARCHITECTURE 6.5, risk R-19).

### B-05 How the sample bank's session behaves (Phase 1)

The session and all data are held in memory only, so a reload or a typed address starts over
at the login page, as the owner described for the real app (D-35, D-42). The back button leads
to "You have been logged out"; that page ends the session, and "Log in again" loads the app
anew. After any new login the data is as at the start. The chosen language is remembered by
the browser, so it survives the reload that every new login involves.

### B-06 The sample bank's login is public (Phase 1)

Username `demo.user`, password `Demo@1234`. They are shown on the login page and in the
README, because they protect nothing. Hard rule 11 (no secrets in git) is about real
passwords and keys; the tool will still read even this password from the secrets file, so the
same journey files work on the bank app.

### B-07 Nothing extra to download for the sample bank (Phase 1)

Icons are drawn inline, so no icon package is installed. The sample bank's own browser check
(`npm run mock:e2e`) uses the Chrome already installed on the machine, so Playwright's browser
download is not needed for it. Whether the bank machine can download Playwright's browser is
still open (Q-04).

### B-08 Development on Node 22.12 or newer, target Node 24 (Phase 1)

`package.json` accepts Node 22.12 and up, because the build container has Node 22. The target
stays Node 24 LTS (D-28): the checks, the build and the browser check were also run on 24.23.0.

### B-09 The sample bank's workspace files move to Phase 2 (Phase 1)

Config, seed, data rules and the shared login and go-home flows for the sample bank are
written in Phase 2, together with the code that reads them. Written earlier they could not be
checked by anything, and would likely not match the parser.

### B-10 The sample workspace's secrets file is committed, on purpose (Phase 2)

`workspaces/mock-bank/secrets.local.yaml` holds the sample bank's public login (B-06), so the
sample journeys run straight after `npm install`. It is the only secrets file in git: the
root `.gitignore` ignores every `secrets.local.yaml` and then makes this one exception. A
workspace made with `autoexplore init` gets its own `.gitignore` that keeps its secrets file
out of git.

### B-11 A wait that runs out does not fail the step (Phase 2)

Settle waits for the page to go quiet. Some pages never do, for example one with a rotating
banner. So when that wait runs out, the step gets a remark, the journey gets a warning, and
the next step is tried. If a later step then fails, the wait that ran out becomes its reason
("Timeout", with what was still going on). Why: failing at once would break journeys on pages
that work fine for a person, and hiding it would lose the best clue when something does fail.

### B-12 A value that changes on every run is left out of the snapshot (Phase 2)

Comparing the pictures of two runs showed two things that differ every time on the sample
bank: the greeting and login time on the dashboard, and the date of a transfer "tomorrow". A
snapshot with such a value would show a visual difference in Applitools on every run. So:

- the journey lists the element under `ignore:` on its `snapshot` step;
- the sample bank got test ids for these values (`dashboard-greeting`,
  `dashboard-last-login`, and `line-...` on each value of a review screen), because a plain
  line of text has no other text-free target;
- to build in Phase 5: the explorer already plans to visit a screen twice and put whatever
  differs under `ignore:` (risk R-07). A date written as `tomorrow` is the same on two visits
  on one day, so that check cannot see it. The explorer therefore also adds, by rule, every
  date field it fills with a relative date, and the place that date is shown again;
- nothing new is asked of a person. `css=` is the way out for a journey written by hand when
  an element has no other target.

### B-13 Failure reasons: four more, and a fixed order (Phase 2)

The plan listed eight reasons. Building the runner needed four more: "Check failed" (an
`expect` step did not hold), "Step could not be done" (the element was found but the action
failed), "Journey file error" (the file has a mistake `lint` reports), and "Address changed,
page did not" (B-04). The rules are tried in one fixed order, written in ARCHITECTURE
section 8, so the same facts always give the same reason. The order puts what the app did
wrong (blank page, app error, a field marked invalid) before what the step could not find,
because that is the cause and the missing element is only the effect.

A journey stopped by a failed shared flow is "blocked", not "failed", and journeys the run
never reached are "skipped". A paused or stopped run ends with exit code 130, the usual code
for Ctrl+C, so a script can tell it from a run that failed.

### B-14 What a trace may record (Phase 2)

A Playwright trace keeps every value typed into the page. The runner therefore starts the
trace after the login flow, and takes no trace at all for a journey that types a `${...}`
secret. `save a trace on failure: no` in the config switches traces off. Checked by opening
the traces of failed runs: none contains the login password.

### B-15 "Found by text" and "healed by text" (Phase 2)

Two different things were both called "healed by text" in the plan. They are now told apart:
a step whose first or only target is `text=` is **found by text** every time it runs; a step
whose earlier targets failed and whose `text=` fallback worked is **healed by text**. Both are
counted together, both are warned about by `lint`, and both put the element at the top of the
test-id worklist. When a step has several targets, the first is tried alone for one second
before the fallbacks get a turn, so a fallback cannot match something else while the page is
still drawing.

### B-16 Two flow names the runner knows (Phase 2)

`journeys/common/login.yaml` and `journeys/common/go-home.yaml` are fixed names. The runner
needs to know which flow logs in (to reuse one login, D-36) and which leads home (D-35), and a
setting for two names nobody will change is one more thing to get wrong. A journey that must
start logged out, such as a wrong-password journey, writes `use: []`.

### B-17 The help page is generated in place (Phase 2)

`autoexplore commands --write` rewrites only the parts of `docs/YAML_COMMANDS.md` that sit
between `<!-- generated: ... -->` markers: the five command tables, the table of shared step
lines, the list of commands that need no target, and the words allowed in a target. The
explanations around them are written by hand and kept. A unit test fails when the page and
the tool disagree, and another runs every example of the page through the parser.

### B-18 Pictures with and without a window (Phase 2)

The exit check "the same screenshots with `--headless` and with `--headed`" holds to the eye
and for Applitools, and almost byte for byte: on the sample bank 11 or 12 of 13 pictures are
identical files, and the others differ by one colour level out of 255 on six to eight pixels
at the rounded edge of a border. Which pictures they are changes from one pair of runs to the
next, so it is rounding inside Chrome and nothing in the page. The check therefore accepts a picture
when no pixel is off by more than 2 of 255 and at most 200 pixels differ at all, and it
reports how many pictures were identical.

### B-19 The exit checks are a script that drives the real command (Phase 2)

`npm run e2e` runs the Phase 2 exit checks: 14 checks that start the real `autoexplore`
command, in copies of the sample workspace, against the sample bank in English and then in
Chinese. It builds the sample bank and serves the build on port 3210, so it can run while
`npm run mock` is open (Vite allows one development server per project) and so nothing is
compiled in the middle of a journey. `VITE_DEFAULT_LANGUAGE=zh` makes the sample bank start
in Chinese; without it nothing changes. Logic that needs no browser is covered by unit tests
(`npm test`).

### B-20 Small rules of the journey reader (Phase 2)

- A file that is not valid YAML gives one message, for the broken line. Follow-up messages
  about the rest of the file would only mislead.
- A typo is matched to the closest known word when it is at most one edit away for short
  words, more for long ones. Two swapped letters count as one edit.
- A missing setting is reported at the section it belongs in; an unknown one at its own line.
- The browser named in the config is tried first. If it cannot be started the other one is
  tried and the report says so (bundled Chromium and installed Chrome, Q-04).

### B-21 The recorder: the page says what was done, Node builds the steps (Phase 3)

The listener in the page works out what an action was and which element it was done to,
because only the page can see that: which dropdown an option list belongs to, which field a
calendar belongs to, that six boxes are one one-time password. It sends one small message per
action. Everything after that is plain logic outside the browser: merging keystrokes into one
`fill`, adding `on screen` and `snapshot`, swapping secrets for their `${...}` names. That
part is covered by unit tests; the listener is covered by the exit checks in a real browser.

The targets of an element are built by the core's page script, not by the recorder, so the
explorer will use the very same code in Phase 4. Each candidate target is tried on the page
with the runner's resolver and kept only when it finds exactly that element.

### B-22 What counts as a new screen while recording (Phase 3)

A screen is the address (path only) plus "a dialog is open". Each action carries the screen
it happened on, and the page also reports a new screen once it has gone quiet, so that a
lazily loaded page is named by its own heading and not by the one before it (R-19). A
calendar or dropdown popup is not a screen, even when the app gives it the role `dialog`, as
the sample bank's date picker does. A journey gets `snapshot` after every `on screen` and at
its end. A shared flow gets none, because a flow runs before many journeys and its pictures
would be the same every time.

### B-23 Secrets in a recording (Phase 3)

The plan said passwords are saved as `${login.password}`, never as typed. In detail:

- any typed value that equals a value in `secrets.local.yaml` is written as that value's
  name, in whichever field it was typed. This is how the user name becomes
  `${login.username}`;
- any other text typed into a password field is not written at all. The step gets
  `with: ${recorded.<field name>}` and the terminal says which line to add to the secrets
  file. The recorder does not write into the secrets file by itself;
- to compare, the typed text reaches the tool's own process on the same machine. It is not
  logged, traced or saved, and the recorder takes no trace or video.

Text typed into an ordinary field is written as typed, as the plan says. A person who types
something private into an ordinary field should reword that line before sharing the file.

### B-24 `--after`, and a file that exists already (Phase 3)

Every journey must run alone. So `record --name X --after <journey>` writes a journey that
begins with a copy of that journey's steps, and `--after <shared flow>` adds the flow to the
`use:` line. A file with the same name is not lost: it is kept beside the new one as
`<name>.yaml.bak`, which no command reads.

### B-25 `press` may carry a target (Phase 3)

`fill` leaves the field, the way a person does before the app checks a value. A recorded
"Enter in the search box" would therefore be pressed nowhere on replay. `press` now takes an
optional `target:`: with one, the key is pressed in that element; without one, wherever the
focus is, as before. No existing journey changes.

### B-26 What `probe` writes (Phase 3)

The plan said: tags, roles, `Mui*` class names and attribute names, no text and no values.
Two things were needed on top to make the report useful for correcting an adapter, and both
were kept inside "structure, not content":

- the value of a fixed list of state attributes whose values are technical words, such as
  `aria-expanded=false` or `type=text`;
- for any other attribute the shape of its value and nothing else: `digits(13)`, `text(8)`,
  `empty`. This shows, for example, whether a calendar writes its days as milliseconds.

The app's own class names are left out and only counted, unless the person adds
`--own-classes`. They are not content, and they are the clearest sign of how the bank's own
components are built, but what leaves the bank machine is the owner's decision, so the
default stays with what the plan promised. Test ids, names and ids are never written: the
report says only that an element has one.

`probe <route>` is refused while `back and reload log out: yes` is set, because typing an
address would log the session out (D-42). `probe` never chooses an option or presses a
button of the app: with `--popups` it opens a list or a calendar and closes it with Escape.

### B-27 How the recorder is checked without a person (Phase 3)

The exit check "a person records the PayNow flow by clicking" is run by a script that plays
the person. The real `autoexplore record` command is started with
`AUTOEXPLORE_RECORD_DRIVER=<script>`; the script gets the recorder's own browser page and
clicks and types in it key by key, through the browser's input system, which produces the
same events as a hand on a mouse. Everything from the page listener to the saved file runs
exactly as for a person. The variable is for the tool's own checks and prints a line when it
is used. What a script cannot show is whether recording feels right to a person; the owner
tries that on the sample bank or at Checkpoint A.

### B-28 What was typed is decided when the typing ends (Phase 3)

The first version asked, at every key, whether the field held a secret. A password typed key
by key was then reported as "not in the secrets file" for its first letters, although the
finished password was in it. So the step builder keeps what a field holds in memory and
decides once, when the person leaves the field: a value of the secrets file becomes its
name, any other password becomes `${recorded.<field>}`. The same unknown password typed into
a second field gets the same name, so "new password" and "confirm new password" ask for one
line in the secrets file, not two. Two different unknown passwords never share a name.

### B-29 The click a browser makes after Enter is not a step (Phase 3)

Enter in a field of a form makes the browser itself click the form's submit button, and that
click looks like a person's. Recorded as it comes, a replay would press Enter, leave the
page, and then fail to find the button. The page listener therefore drops a click that was
made by the keyboard (not by a pointer), on another element, right after Enter in a field.
`press: Enter` with the field as its target says what the person did.

The opposite case exists too. Enter or Space on a menu item or on an option of an open list
produces no click at all: these are list items, not buttons, and Material UI acts on the key
itself. A listener that waits for clicks would lose the step silently, and the journey would
replay wrongly. So the listener also hears Enter and Space on such elements and writes the
step a click on them gives. Real buttons and links are left to the click the browser makes.

### B-30 The probe report: tags, limits, and how "no content" is checked (Phase 3)

- Every line has a tag of its own (`E3`, `E3a`, `E3b`), not only every entry, because the
  owner points at lines in a photo (D-30).
- With `--popups` at most four of each kind are opened, and none after one that did not
  close with Escape. A page with twenty dropdowns built the same way needs no twenty
  entries, and a popup left open would be in the way of the next one and of the person.
- What a click draws for a moment (Material UI's ripple) is not counted as "appeared".
- A part of the page's address that looks like a record number is replaced by its shape.
- "No content in the report" is not left to reading the code. Exit check T probes a page of
  the sample bank and searches the report for every test id, every sentence of the text
  table and every value of the mock data. On the first run it looked for 60 test ids, 164
  sentences and 34 values, and found none.

### B-31 Smaller choices made while building the recorder (Phase 3)

- A shared flow recorded with `--after <flow>` logs in first, like a journey does. Only a
  flow recorded with no `--after` starts logged out, on the login page.
- Going back to a page after a dialog closes is a new screen, so it gets `on screen` and
  `snapshot` again. The recorder cannot know whether the page changed behind the dialog
  (after "Save" it did, after Escape it did not). The person deletes what is not wanted.
  When Applitools is added, two checkpoints of one journey may then carry the same name;
  how they are told apart is settled in that phase.
- The name of a screen is the heading the page shows, as it is. Names are for people and
  are never matched, so the person may reword them. The two pages the config knows are the
  exception: see B-32.
- The exit checks replay every recording made in English against the sample bank in
  Chinese, with no healed step allowed. That is the proof that what the recorder writes
  first on each step is text-free.

### B-32 What `doctor` prints is safe to pass on, and the home page is called "Home"

Found while preparing Checkpoint A, where the owner sends a photo of the `doctor` output.

- **The problem.** When the login or go-home flow failed, `doctor` printed the failing step
  as written and the full message. A step as written holds the words on the page
  (`click: Pay & transfer`), the message quotes targets (`testid=...`, `text=...`), and an
  app error is quoted as the app wrote it. A recorded flow also began with
  `on screen: Good evening, <name>`, because the home page's heading is a greeting.
- **Decision for `doctor`.** By default it prints only what cannot come from the page: the
  reason from the fixed list, the file, the line and the command of the failing step. A flow
  file with mistakes is reported with its line numbers. Test ids used twice are counted, not
  listed. The home folder in a browser error is written as `~`, because its name is the
  person's login name. `--details` adds the rest, each line marked `detail:`, with a notice
  that this output is not for passing on.
- **Decision for the recorder.** The screen at the config's `home page` is always named
  "Home" and the one at `login page` "Login", whatever heading they show. Other screens keep
  their heading. So a recorded journey starts with `on screen: Home`, and the snapshot of
  the home page keeps one name whatever the time of day.
- **To make it possible** a failure now also carries the step's command and, for a failure
  inside a shared flow, the reason inside the flow (`cause`). Both are additions to
  `results.json`; nothing that reads it had to change.
- **How it is checked.** Exit check J breaks the login flow with a step whose label is a
  sentence of the sample bank and whose target is one of its test ids, then compares the
  output with every test id, sentence and value of the sample bank, as check T does for
  `probe`. With `--details` the same words must be there.

### B-33 How the crawl is built (Phase 4)

The full description is `docs/ARCHITECTURE.md`, section 7.13. The choices, and why:

- **Actions belong to a screen, not to a state.** A tab, accordion or button tried from one
  state of a screen is not tried again from the others. Without this every tab of a page
  would be tried once per tab already open, and every return would need a trip home and a
  replay. The cost: a button that does something different depending on which tab is open is
  tried only once. Phase 5 tries the variants that matter (7.6).
- **The top menu is tried once in the whole crawl**, and what it opens is recorded as one
  click from home. A person's top menu leads to the same place from every screen.
- **Lists are merged only when the app says they are lists**: table rows and list items of
  the same shape, or elements whose test ids are the same once digits are replaced
  (`account-card`, `payee-row-3`). Cards of the same shape without such a sign are each
  clicked. Merging them would lose screens on a page of service cards, which is built
  exactly like a list; not merging a long list of cards only costs time, and each of them
  then leads to a screen already known.
- **Some things that look like lists never are**: menu items, tabs, and anything inside a
  navigation bar, menu, tab bar or list box each lead somewhere different. Rows whose links
  lead to different kinds of page (numbers left aside) are not one list either. The first
  crawl of the sample bank merged Edit and Delete of the payee menu, which hid the Delete
  payee? dialog. The ripple Material UI draws inside a focused button is left out of the
  shape, because it made one row of the payee table look different from the others.
- **An item of a list is keyed by the list**, with its numbers replaced
  (`list: testid=payee-table > row[#] > icon button[#]`), so it is one action whichever row
  happens to be first. `rows per list` above 1 keeps that many rows, each its own action.
- **How an action is known.** By its first text-free target. When that is only a place
  (`main > card[2]`), the label is added to the key, because two tabs of one page can show
  different cards in the same place: on the sample bank, "To my accounts" on the Transfer
  tab and "Manage billers" on the Pay bills tab. The state fingerprint still has no text in
  it. Top menu items are keyed by kind, where they lead and label, because the target that
  finds them changes with what else the screen holds.
- **A menu is named after the button that opened it** ("Payee options menu"): it has no
  heading, and the page's title is not its name. The area of a screen is the seed's entry
  point its path starts with, or Home.
- **Buttons and dialogs are clicked as they are.** Phase 4 fills nothing, but an enabled
  Save, Next or Delete is clicked with whatever the screen already holds: an empty form
  usually answers with its own error messages, an edit dialog saves what it showed. Anything
  that must never be clicked goes in the seed's do-not-click list. A button that opens the
  file window is part of the upload field and is not clicked.
- **Fields are not clicked in Phase 4**, including the buttons inside them (calendar, show
  password). A disabled button is not clicked either. They are listed as a form that needs
  input, which is the work of Phase 5.
- **Escape before going home.** A dialog or menu may cover the top menu, so the crawl
  presses Escape first. If the dialog stays, it logs in again.
- **"Ended the session"** is landing on the login page or on a `route:` of the
  do-not-click list. It is recorded like a white page, and the crawl logs in again.
- **The action being done is saved before the click.** After a crash it is done again on
  `--resume`, before anything else; nothing finished is redone. After the click the state is
  saved first and the action log line written second, so a crash between the two can lose a
  log line but never redo a click (since B-48 the line is saved in the state too and put back
  on resume). The action log has one line per action, which is how the
  exit check proves it. The first Ctrl+C pauses after the click in progress; a second one
  ends at once, like a kill.
- **The crawl writes the test-id worklist from every element it met**, so it is longer than
  the one a run writes from the steps it ran. Each writes `reports/testid-worklist.md`; the
  latest wins, and its first line says which wrote it.
- **The seed is now read strictly by `explore`**, with each mistake reported by line like the
  config. The runner still reads only `upload file` from it, so a mistake in a part the
  runner does not use never stops a run.

### B-34 What Checkpoint A changed (7 Dec 2026)

The owner's first trial on the bank machine (`docs/SITE_NOTES.md`, section 6) showed six
things the tool did not handle. Each is fixed before Phase 4 goes on (D-44):

- **The recorder leaves out a click on a link that leads to another site or opens a new
  tab**, and prints `(left out: ...)` in its place. A replay refuses such a link, so writing
  it only makes a journey that cannot pass. The explorer already never clicks them.
- **One-time password boxes without maxlength.** A box is part of a code when it is a
  text-like input that is narrow (64 pixels or less) and asks for a numeric keyboard
  (`inputmode=numeric` or `type=tel`/`number`), and 4 to 8 such boxes sit together within
  five levels, with no other text field among them. `maxlength=1` boxes and
  `autocomplete=one-time-code` work as before. Width is used because a single numeric
  field (an amount, a phone number) is wide, and a row of code boxes never is.
- **A read-only date field with a clickable end adornment.** A text-like input is a date
  field when it is read-only or asks for no keyboard (`inputmode=none`), has a clickable
  end part (a button, or an adornment that reacts to clicks), and either a date-like word
  is in its classes or design-system name (as before), or the icon in it is a calendar
  (`data-testid` of a Material UI icon), or the text it holds has a year and a month in
  it. Only the read-only case reads the value, because a person cannot type into it, so
  the value is the app's own. The clickable part, or the input itself when there is
  none, is what opens the calendar. Anything inside a field's input box is never a card.
  How the calendar is read is unchanged (`data-timestamp` on day buttons) for now. The
  owner's probe of the open Pay to cards picker showed no day buttons and no month arrows:
  a dialog (`aria-modal`, with a label) holding one `role=listbox` with a label, whose items
  the probe could not describe. So **probe now describes the items of a list or grid it
  gives no kind** (`holds, x31: div role=option ...`, up to two shapes, and how many react
  to clicks), and the popup part says how many of its repeated items react to clicks. How
  `pick date` reads such a picker is decided once that probe and the owner's description
  of the picker are in.
- **Probe leaves out the hidden twin input of a dropdown** (`MuiSelect-nativeInput`, or any
  `aria-hidden` input next to a dropdown), which was listed as "not recognised".
- **An option marked read-only, or a list heading, is not enabled.** A Material UI
  dropdown gives its group headings the role of an option. Recording and replay are
  unchanged (an option is still found by its value or position); Phase 5 picks only
  enabled options.
- **`init` writes a small sample PDF** at `fixtures/sample-upload.pdf`, so the upload check
  of `doctor` passes on a new workspace. **Doctor** counts test ids on the home page only
  after it is quiet, and when the first step of the login flow finds a blank page it says
  to check `base url` and `login page` in the config, not the secrets file.

### B-35 A calendar whose days carry no date attribute (7 Dec 2026)

The bank's date picker (Pay to cards, `docs/SITE_NOTES.md` section 6) is a dialog with a
month dropdown, a year dropdown (each opens a grid of its own), arrows to the months before
and after, and the days of the month as items of a list box (`role=option`). Picking a day
closes it. No day carries `data-timestamp`, so the tool found no days. What changed:

- **The day a cell stands for** is its `data-timestamp`, as before, or else the date the
  app's own React component for that cell was given: a `day` or `date` prop that is a
  `Date`, or a date object that turns into milliseconds (dayjs, moment, Luxon), found at
  most three levels up from the cell. This reads no page text, so it works in every
  language, like the timestamp. Only list items (`role=option` in a list box), grid cells
  and buttons in a grid count as cells, inside a dialog or popup, and a set of them counts
  as a calendar only when at least 7 have a date, no two the same, all within 42 days. A
  table of payments whose rows carry dates is never mistaken for one.
- **An open calendar is not a dialog screen**, whichever way its days carry their dates.
  Before, only a calendar with `data-timestamp` was left out, so the bank's calendar made
  the recorder write an `on screen` step for it.
- **Moving between months** uses the arrows: the last two buttons above the days, or icons
  there that react to clicks when the arrows are not buttons. The month and year dropdowns
  are not used. The month dropdown opens a 3 by 4 grid of months, the year dropdown a row of
  three years (this year and the two after), both in place of the days.
- **While recording, every click inside the open calendar is part of picking the date**,
  including the month and year grids, which hide the days for a moment. The calendar is
  checked before the options of a list, because its days are options too. The owner's
  recording with the old recorder showed both faults: the clicks on the year and the month
  were written as steps, and the day was written as `select: From, option: 2`, an option of
  the account dropdown opened before it.
- **Ids that React makes up are never targets**: `«r1j»` (React 19.0 and 19.1) and `_r_1j_`
  (React 19.2) join `:r1j:` (React 18). The owner's recording had two fields found by such
  an id. `lint` warns about them in files already written.
- The sample bank's calendar is now built like the bank's, so the exit checks cover this
  way and not the `data-timestamp` one. The `data-timestamp` way is unchanged code.
- **The three small buttons, one disabled and marked current**, are on the page after
  logging out (`/auth/logout`), not in the logged-in header: almost surely the language
  switch (D-29). The explorer never logs out on purpose, so it never meets them.

### B-36 How form filling and journeys are built (Phase 5, design of 8 Dec 2026)

The detail is in `docs/ARCHITECTURE.md`, section 7.14. The choices worth knowing:

- **The main button is the last `contained` or `type=submit` button** of the dialog, or of
  the page content outside the shell. No text is read, so it works in every language. The
  bank's main buttons are `contained` (`docs/SITE_NOTES.md` 6a). Outlined and text buttons
  (Go back, Cancel) stay plain clicks, which is also what keeps their paths out of the
  journeys (D-34).
- **A form action is keyed by its main button and the keys of its fields**, not by the
  state. So PayNow's four tabs give four forms, and a success message that appears after
  Save does not make a second form.
- **Fields that already hold a value are left alone** unless a rule names them or the app
  flags them. Edit dialogs then save what they showed, and a value the app filled in itself
  is not broken. Dates, passwords, one-time passwords and uploads are always filled.
- **The workspace's rules come first, then a few built-in ones.** The built-in rules are
  generic (amount, email, passwords, number, text), so a new app needs few rules. The
  current password is `${login.password}`, written as such: the password never lands in a
  journey or in `data-rules.yaml`.
- **The ladder tries an example the app gives itself first.** Many apps say "for example
  S1234567A" in a hint or an error message. Reading it is plain text matching, no AI, and it
  passes fields whose format no generic value fits. The page text stays in memory.
- **Variants come from what the form shows, not from option names.** Options that show the
  same fields are one group; a field under `try every option` is the way to split options
  that look alike but follow different rules (the card type on the sample bank).
- **A journey is a path to a leaf of the tree of first visits, or a path that ends with a
  commit back to a known screen.** Screens in the middle are covered by the longer
  journeys. Navigation-only leaves, such as a filter chip on the dashboard, are journeys
  too: they are cheap and they check that the screen still opens.
- **Names are made from the app's English labels, and stay stable**: the same crawl of the
  same app writes the same files, byte for byte. The random picks use the seed's `random
  seed` and the field's key, never the order of the crawl.
- **Only new or changed journeys are replayed for verification**, so a second crawl of an
  unchanged app is quick and writes nothing. Ignore lines are only ever added, so a
  greeting that changes with the time of day is ignored from then on instead of flapping.
- **The stuck queue is resolved with `explore --resolve`** until the control center
  (Phase 8) gives it a page.
- **The sample bank gains a promo code form that only a person can pass**, so the stuck
  queue, ask mode and `--resolve` are tested against a real form.

### B-37 Journeys from the crawl, as built (Phase 5.2, 8 Dec 2026)

Choices made while building step 5.2, on top of B-36. The detail is in
`docs/ARCHITECTURE.md`, section 7.14.

- **A commit to a known screen off its own way goes on to the end of the flow.** The second
  PayNow tab reaches the same review screen as the first, so without this its journey would
  stop at the review. It now goes on through Confirm and the one-time password to the
  result, as the answer key counts it. A commit back to a screen on its own way (Save on a
  payee dialog, back to Pay & transfer) still ends there.
- **The signature index lives at `.autoexplore/journeys.json`**, not in the crawl folder: a
  new crawl sets the crawl folder aside, and the index must survive it for names to stay and
  for gone journeys to be retired.
- **A journey a person moved to `manual/` is not written to `generated/` again**, rather
  than written and then overruled at run time: a second crawl then changes no file.
- **Changing regions are found by hashes of small texts**, read by the crawl on each state's
  first visit and again by the replay. A text that looks like a date or a time is always
  ignored. The texts never leave the page; only an 8-character hash is kept.
- **The replay runs the journey's steps through the runner, in the crawl's own browser**,
  and checks the screen at each snapshot, instead of a separate `autoexplore run`. It is the
  same steps, logged in afresh, and it lets the crawl compare texts at each snapshot. Exit
  check AA also runs `autoexplore run` on the written journeys.
- **`--max-journeys` counts journeys that can be planned now**, checked before each action,
  and stops the crawl as at any other limit. Journeys are then written.

### B-38 Help from a person, as built (Phase 5.3, 8 Dec 2026)

Choices made while building step 5.3, on top of B-36 and D-39. The detail is in
`docs/ARCHITECTURE.md`, section 7.14.

- **Each question starts from a fresh login.** The recorder's listener can only be put into
  a new browser context, so the crawl logs in again, clicks back to the form and fills it
  with its own values before the person is asked. The person then only fixes what is wrong.
- **The form counts as passed only after its main button was pressed** (a click on it, or
  Enter) and the page then shows another state or a new success message, with no menu open.
  Typing alone, or a page that changes while the person is still typing, is not a pass.
- **The stuck queue stays in `crawl.json`** with the rest of the crawl, not in a file of its
  own, and is listed for people in `reports/stuck.md`. One file to resume from, one to read.
- **`--resolve` takes no other crawl option, refuses `--headless`, and writes no journeys.**
  It only answers the queue; the next crawl passes those forms by the saved rules and
  writes their journeys, so every written journey still comes from a crawl.
- **A form a person passed is counted.** The coverage report shows how many passed forms
  needed a person, and every crawl ends with a line of counts only (screens, forms, forms
  passed by a person, stuck forms, clicks, logins, time). That line holds no text of the
  app, so it can leave the bank machine; it gives the first number of the 5% goal
  (`docs/HUMAN_EFFORT.md`, section 9) at Checkpoint B.

### B-39 Two fixes found by the exit checks of Phase 5 (8 Dec 2026)

- **A form is filled only where its state's own way leads.** The three edit buttons of Your
  details open dialogs that look alike, so they are one state, reached first by the first
  button (mobile number). The crawl had filled that state's form after arriving by the
  second button (email address), so the journey opened the mobile number dialog and typed
  an email address, and its replay failed. Now, when the crawl is at a state by another way,
  it goes there again by the state's own way before it fills the form. It costs one trip
  home and back for such a form. Telling such dialogs apart by their words would break the
  rule that states are recognised without the app's text (P-19), so it was not chosen.
- **An error message that flags no field still moves the ladder.** The promo code form only
  shows a message under the form. Before, the form was parked after the first value; now the
  text boxes whose value the tool chose by itself go down the ladder, three presses in all,
  and the stuck queue shows the values tried. A value from a rule or from a person is never
  changed.

### B-40 Three more fixes found by the exit checks of Phase 5 (8 Dec 2026)

- **In a dialog, what a text field allows is part of its identity.** The three edit buttons
  of Your details open one dialog component whose only differences, without text, are the
  field's limits (maximum length 11, 60 and 120). It was one state, so one journey was
  written where the answer key has three. Now a dialog's state and screen include each text
  field's type, keyboard, lengths and lines; pages do not, because their route already tells
  them apart and their fields change while they are filled.
- **A field that becomes required makes another shape.** Bank country China makes Payee
  city required and shows no new field, so all five countries were one shape. The shape of
  an option now also notes which fields are required, which gives the two journeys the
  answer key lists.
- **A journey whose last move commits ends with a commit.** The Save of Edit payee leads to a
  state of Pay & transfer seen first right then, so its journey ended at a leaf and was not
  counted as a commit, although it saves the payee. The ending now follows the last move.

### B-41 A page with no main part keeps its header as the shell (Checkpoint B, 8 Dec 2026)

The first area crawl on the bank app logged in, found nothing in "Pay & transfer" and
stopped. Its targets carry no `main >`, so the bank's pages have no `main` part: the whole
body is the content. On such a page the explorer's page script left out everything inside
the header and added no shell part for it, so the top menu was never seen and every action
of the home page was outside the area. Now the outermost header, nav and footer parts are
the shell whether or not the page has a main part. When an area crawl still cannot enter
its area, it says so and names the top menu items it found.

### B-42 What Checkpoint B changed (8 Dec 2026)

The first crawls of one area of the bank app, on the owner's laptop, found four problems and
one question. What each was and what changed:

- **A dropdown under `pick one at random` was never picked.** The bank's dropdowns have group
  headings among their options; a heading has the role of an option but cannot be picked.
  The seeded pick, the probe and the ladder counted positions over every option, so they
  could land on a heading, and the step failed. Now the count of a list also names the
  positions that cannot be picked (disabled, read-only, a Material UI subheader), and every
  pick is made among the others. Positions still count every option, because a journey's
  `option:` does. Lists with no heading pick as before.
- **An amount and a card number got `Test`.** The amount's words did not say "amount": only
  the currency beside the value did. An amount is now also known by a currency in its label
  or hints (the text beside the value is read as a hint), a placeholder like `0.00`, or a
  decimal keyboard, unless its words name a count (income, quantity). A card number gets a
  made-up number that passes the Luhn check (`4000000000000002`), never a real card. And a
  main button that stays disabled though no field is flagged now sends the text boxes the
  tool filled by itself down the ladder, up to three rounds, before the form is parked.
- **Review screens were always left by Go back.** The crawl took the actions of a screen in
  page order, and Go back comes before Confirm. Now a screen's form comes first, then its
  main button, then the rest in page order. A main button that changes nothing at once is
  looked at again for up to 2 seconds, so the one-time password dialog that opens once the
  app answers is seen and filled, not closed.
- **Ask mode and `--resolve` could not get back to the form.** Two habits of the bank app:
  after login it opens the page that was open when the last session ended, and it remembers
  the last tab chosen (Transfer or Pay bills) between sessions. So the login flow failed at
  its last `on screen` check, and replayed paths missed a tab click. Changes:
  - When the login flow fails only at its last step, an `on screen` check, away from the
    login page, `common/go-home` brings the page home and the login counts as passed. This
    is in the runner, so `run` and the replays that verify journeys cope too. The first such
    login waits the whole step limit; later logins of the same run wait 3 seconds at most
    before going home, so 40 journey replays do not pay that wait 40 times.
  - A path is replayed one step at a time. A step that cannot be done is tried again after
    a side step: when the page shows another state of the screen the path expects, a click
    the crawl already made there, which led to the expected state, is made again. That click
    is then written into the state's way, and into the ways of the states found from it
    (unless another state has the same way, or they start with another tab of their own), so
    the journeys click the tab they need instead of relying on the app's memory.
  - A state keeps its known way when a shorter way only leaves clicks out of it: the app
    remembered those clicks, and a new session would not.
  - A state off the home screen takes a way that starts at the top menu over one that starts
    with a click inside the home page, even when that one is shorter, and the states found
    from it move with it. Journeys run one after another reach home by the go-home flow,
    and home can still show a filter from the journey before, so "the second button of
    home" was another button (the sample's "Transfer" became "Pay card bill"). The top menu
    is the same every time.
  - When a form cannot be read again in ask mode, the terminal says so before it is parked.
- **Found while checking the above.** Taking forms first made the crawl fill a form right
  after another form on the same page was saved (the second accordion of Manage
  notifications, after the first one's Save). The page then held the saved setting, so the
  journey, replayed from a fresh login, changed nothing and its Save stayed disabled. The
  way the crawl came to a state now includes the forms it passed on the way, and a form is
  filled only where that way is the state's own (B-39), so it goes there again first. And
  a travel that ends on the state before a dialog that opens late looks again for up to 2
  seconds, as a click does.
- **Kept as checks.** `npm run e2e:habits` runs two small apps that behave like the bank app
  at Checkpoint B: one opens the last page after login and makes requests to other sites;
  the other also remembers its tab, flips it on every login, has a list with headings, an
  amount marked only by `S$`, and a review screen whose code dialog opens late. The crawl
  must confirm the payment and write journeys that all pass their replay.
- **The question: is parking and starting again from login right?** Parking is right for a
  crawl nobody watches. Starting again from login was the costly part, because a pop-up of
  the office proxy (a password prompt of Chrome, outside the page) blocked each new
  login and came back on every change of page. The pop-up comes from requests the app makes
  to other sites, which go through that proxy. Now:
  - The browser stops every request to a host other than the app's own and this computer's,
    inside the browser, before it leaves the machine (`block other sites: yes`, the
    default; `allow sites` names exceptions). The proxy is never asked, so it never asks
    back, and nothing of the app's traffic leaves the machine. The tool never asks for or
    stores the proxy password. `doctor` prints only the count of stopped requests.
  - After parking, the crawl goes home by clicking first and logs in afresh only when that
    fails.

### B-43 The top menu can be drawn after the rest of the page (Checkpoint B, 10 Dec 2026)

The second area crawl on the bank app, after B-42, stopped on the home page again with no
top menu and 0 clicks, although probe showed the four tabs inside the header. B-41 still
held: a page built like the bank's home page with its header drawn at once was crawled
well. The same page with its header drawn 2.5 seconds after the rest gave exactly the
owner's result. The crawl looked at the home page once, right after login, before the menu
was there. Before B-42 the office proxy's password pop-up held up every page for a few
seconds, which most likely gave the menu time to appear; with other sites blocked the crawl
looks sooner. Now, until the crawl knows a top menu, the page after login is looked at again
every half second until the menu shows and stays the same for one more look, for up to the
first-visit time (`first visit to an area`, 60 seconds by default), once per run. The menu
is the header's items named in `entry points` (or the area); with no entry points, any
header, nav or footer item that stays in the app. A footer link alone is not a menu: the
bank's footer links were there at once. The terminal says how long the crawl waited, or
that no menu showed. `npm run e2e:habits` crawls a page built like the bank's home page
twice, with the header drawn at once (B-41) and late (B-43).

### B-44 Every fix keeps a check of its own (10 Dec 2026)

The owner asked that no fix be broken again unnoticed. An audit of the 45 fixes of B-34,
B-35 and B-41 to B-43 found 21 with a check that fails when the fix is undone, 10 covered in
part and 14 with none: the page scripts have no unit tests (they need a browser), and the
sample bank does not have most of the bank app's habits. Two `e2e:habits` checks were added,
each check named after its entry and each shown to fail when its fix is undone in a copy:
`page-reading.ts` (code boxes and what is not one, date fields by icon, by a real button and
by `inputmode=none`, the adornment that is not a card, the hidden twin input in probe,
read-only options and list headings, calendar days from React props three levels up, in
list boxes, grid cells and grid buttons, what is not a calendar, months reached by the
arrows) and `crawl-habits.ts` (going home by clicking after a park, the value ladder for a
box the app refuses silently, the ask-mode line for a form that cannot be read again,
doctor's hint for a blank login page and its count of stopped requests). `menu-in-header.ts`
also covers an app with no top menu (one wait per run) and the menu without entry points.
Still covered in part only: a same-tab link to another site in the recorder, probe's
description of an unknown list, the year grid of the calendar (used only when tomorrow is
in the next year), the exceptions of the side-step rewrite, the late dialog during travel,
and doctor counting test ids after the page is quiet. `npm run check` and `npm run
e2e:habits` run before every copy to the laptop (CLAUDE.md).

### B-45 A dropdown list left open never stops the crawl (Checkpoint B, 10 Dec 2026)

The owner's crawl of "Pay & transfer" stopped at action 91, on "Enter payee's details": the
click on a dropdown waited the whole step time and failed, because a Material UI menu
(`role=presentation`, `MuiPopover-root MuiMenu-root`, with an invisible backdrop over the
whole page) was still open from the dropdown counted before it. The error came from the
count of a dropdown's options, which clicks the page directly, outside the step runner, and
nothing caught it, so the whole crawl ended. Now:
- Before a dropdown is opened to count its options, and after its options are counted, a
  list or menu left open (`.MuiPopover-root`, `.MuiMenu-root` that does not hold the field)
  is closed: Escape twice, then a click on the corner of its backdrop. A failed click there
  leaves the count unknown; it never throws.
- An error while a form is filled closes any open menu and fills the form once more. A second
  error makes it a form the tool cannot pass: in ask mode a person is asked, otherwise it is
  parked, and the crawl goes on from home. In ask mode, when the tool's own filling fails,
  the person is still asked and fills what is missing.
- Any other error in one action marks that action failed, with the error's first line as its
  note, and the crawl goes on from home. Only a failed login or a closed browser ends a crawl.
`e2e/habits/open-menu.ts` builds the bank's menu (Escape hides its list but leaves the
backdrop): it fails on the old code and passes now, in three modes: a menu that a click on
its backdrop closes (the form passes), one that never closes (the form is parked and the
crawl goes on), and the same in ask mode (a person is asked).

### B-46 Applitools uploads follow the team's standard (10 Dec 2026)

The owner's team has a standard for Applitools names (photos of its page) and a pull request
in another of the bank's repositories that uploads through the office proxy (photos of it).
The owner answered Q-18 to Q-30 on 10 Dec 2026. This replaces P-11's "one test per journey,
one batch per run". The work was pulled in between the phases; Checkpoint B goes on after it.

- **One batch per journey, one Applitools test per `snapshot` step.** Applitools compares a
  picture with the baseline that has the same application name, test name, baseline
  environment name and branch (and the same server and team). The batch and sequence names
  only group the results.
- **Names.**
  - Batch: the journey's title with special characters removed and spaces written as `_`,
    then `_` and the platform: `Pay_to_cards_happy_Web`. No Jira number.
  - Sequence: `autoExplore_<application name>`.
  - Application name: the journey's area, which is the first folder under `generated/` or
    `manual/`, looked up in `applitools: app names` (on the bank app Accounts, Pay &
    transfer, Wealth and Services are accounts, payOrTransfer, wealth and services). An area
    not in the table gets its words in camelCase; a journey outside an area folder gets
    `app name`.
  - Test name: the journey's title and the snapshot's name, each in camelCase, joined by
    `_`: `payToCardsHappy_transferResultPayNow`, with 2, 3 … added for a repeat in one
    journey. The owner agreed to the snapshot's name alone (Q-22); that would make two
    journeys in one area share a baseline whenever their screens have the same name (two
    error states of one form would be compared with each other), so it was asked again, and
    the owner chose journey and screen (Q-31, 10 Dec 2026). `test names: screen only` gives
    the first form.
  - Baseline environment name: the browser and its size, `chrome1440x900`, until the design
    team names it (`environment name`, allowed only with one browser). In the Ultrafast Grid
    each browser in `browsers` gets its own, so their baselines never mix.
  - Branch: none unless `branch` is set (later, when baselines move to a branch per
    platform).
  - Every test carries the properties `Platform` and `Application Name`, the two filters the
    standard uses.
- **As in the team's code:** match level `Layout`, the full page, accessibility checked
  against WCAG 2.1 level AA, and a visual difference never fails a journey (D-32). The team's
  code does not save a test with no baseline, because its baselines come from Figma;
  Playground has none, so here new tests are saved (`save new tests: yes`, the owner's
  choice, Q-29).
- **Both modes**, the Ultrafast Grid by default because the team uses it (D-41, Q-25). The
  names are the same in both. A baseline made in one mode should be compared in the same
  mode: the Ultrafast Grid draws the page on Applitools' browsers, classic takes the picture
  in the laptop's browser.
- **Where the settings come from.** The environment first, then the workspace's `.env`
  (git-ignored), as in the team's code:
  - `APPLITOOLS_API_KEY`; without it, `~/.netrc`, `machine applitools.<team>`, where `team`
    is a config setting (default `playground`).
  - `APPLITOOLS_SERVER_URL`; without it, `server url` in the config, default
    `https://eyesapi.applitools.com`. The bank's own Applitools host goes only in the `.env`
    on the bank laptop, never in the repository (owner, Q-28).
  - `HTTPS_PROXY`: uploads go through it when it is set.
  - `APPLITOOLS_PROXY_AUTH=negotiate`: the proxy login uses Kerberos.
  Only these four keys are read from the `.env` (`https_proxy` in lower case counts as
  `HTTPS_PROXY`).
- **The two `.tgz` files of the team's PR.** Checked on 10 Dec 2026: Applitools released
  Kerberos login to the HTTPS proxy in its own package (`@applitools/req` 1.12.0, 29 Nov 2026,
  "Kerberos Negotiate auth for the HTTPS proxy", AD-17517). `@applitools/eyes-playwright`
  1.56.1, the version the team's PR asks for, comes with `@applitools/req` 1.13.0, which has
  it. So the patched `@applitools/req` file and the `overrides` are not needed. The `kerberos`
  package still is: the SDK loads it from the folder the tool runs in, and the public package
  downloads or compiles its native part when it is installed, which the bank's network
  blocks; hence the team's prebuilt file for Apple Silicon Macs. The owner copies that one
  file once into `vendor/` at the top of the AutoExplore folder (git-ignored). When a run
  needs Kerberos and `kerberos` cannot be loaded, the tool unpacks the file into
  `node_modules/kerberos` by itself. An `npm install` removes it again, and the next run puts
  it back. No command to run, and `package.json` and the lock file never name it. The file's
  name and version carry the bank's name, so the tool never prints them. If Applitools' own
  Kerberos login does not work on the bank's network, the fallback is the team's way (the
  patched file through `overrides`), kept in a git-ignored folder.
- `@applitools/eyes-playwright` is pinned at 1.56.1 and loaded only when Applitools is on.
- **Errors.** An upload error never fails a journey; it is a remark on the journey. After an
  error that would happen again on every picture (no key, a wrong key, the server or the
  proxy cannot be reached), nothing more is sent in that run, and the report says why, once.
- **Results** are collected at the end of the run and before a pause, and listed in the
  report's "Visual differences" section with a link to each test: different from the
  baseline, saved as a new baseline, new and not saved, could not be sent, and a failed
  accessibility check.
- **`doctor`** says whether the key was found and where (never the key), whether the server
  and the proxy come from the environment (never the addresses), whether Kerberos is ready,
  and checks the connection through the same path the uploads take.

### B-47 The kerberos file is unpacked the way npm does (10 Dec 2026)

On the owner's first `doctor` with Applitools switched on, macOS refused to load
`kerberos.node` ("Apple could not verify ... is free of malware"). The team's prebuilt file
had come to the laptop as a download, so it carries macOS's quarantine mark; the Mac's own
`tar`, which B-46 used to unpack it, passes that mark on to every file it unpacks, and macOS
refuses to load a marked native module that Apple has not notarised. npm unpacks packages
itself and never sets the mark, which is why the team's own setup does not see this. Now:
- The tool unpacks the file itself, the way npm does (gzip, then the tar entries: files and
  folders only; a path that would land outside the target folder stops the unpacking). No
  `tar` command, so no mark is passed on.
- If loading the native part is refused anyway (a message with "system policy", "not valid
  for use in process", "code signature" or "quarantine"), `doctor` and the run say so and
  print the commands that clear the mark, to run in the AutoExplore folder:
  `xattr -d com.apple.quarantine vendor/kerberos-*.tgz` and
  `xattr -dr com.apple.quarantine node_modules/kerberos`. The tool never clears the mark
  itself: that is the owner's decision about the team's file.
- The run loads the native part before the first upload, so a refusal is reported once,
  with the commands, instead of as a failed upload.
Unit checks (`test/applitools.test.ts`, B-47): a `.tgz` made for the test is unpacked file for
file; an entry with `../` stops the unpacking; long names in pax and GNU headers; the refusal
message gives the commands. The quarantine mark itself exists only on a Mac and is not
checked in the container.

### B-48 A crawl killed between its state and its log line gets the line back (10 Dec 2026)

The full e2e run of 10 Dec 2026 failed check X once ("the action log must have one line per
click. expected: 135, found: 134") and passed when it was run again. X kills the crawl at a
random moment. The kill landed after the state was saved (so the click counts as done and is
rightly not done again on resume) but before its line reached `actions.log`. Nothing was
clicked twice; the log was one line short. Now the last action's log line is saved inside the
state as well (`lastLog`), and a crawl that starts from a saved state appends it to the log
when the log's last line has a lower number. A unit check in `test/explorer.test.ts` (B-48)
saves a state with a line that is missing from the log and shows that it is put back once,
and not twice.

### B-49 Error screens are recorded once and not explored (Checkpoint B, 10 Dec 2026)

The owner's rerun of Pay & transfer showed two things. Manage GIRO opens `/giro/landing`,
whose page says "Unable to retrieve your GIRO arrangements", and a "Something went wrong /
Try again later" dialog opens over it a moment later. The crawl went back there again and
again. And Update transfer limits led to `/manageTransferLimit`, where the app threw and the
webpack "Uncaught runtime errors" overlay covered the page: the crawl took it for a normal
page and wrote a journey for it. Why it kept going back: the dialog opens after the crawl has
looked at the page, so the page's buttons were recorded as untried. Each one cost a fresh trip
there, and each trip ended on the dialog that covers them.

What counts as an error screen (agreed with the owner):

- **an error dialog**: an open dialog whose text holds one of the error words;
- **an error message on the page**: no dialog open, and the page's own text holds one of the
  error words ("Unable to retrieve your GIRO arrangements");
- **an app crash**: the development overlay of webpack (`iframe#webpack-dev-server-client-overlay`,
  "Uncaught runtime errors" or "Compiled with problems") or of Vite (`vite-error-overlay`)
  covers the page;
- **a white page** (6.6), as before.

The error words are a list in `explore.seed.yaml`, `error words`. Left out, the defaults are:
Something went wrong, Try again later, Unable to, An error occurred, An error has occurred,
Service unavailable, Temporarily unavailable, Page not found. When the list is written, it
replaces the defaults; an empty list leaves only crashes and white pages. Case does not matter,
a word matches only whole words (in languages written with spaces), and a trailing "…" or "..."
is ignored. Words are matched in the language the app shows, so a workspace in another
language adds its own. Text that never counts: messages under a field (that is form
validation), labels, the fields themselves, buttons and links ("Try again" on a button is not
an error), and the header, menu and footer.

What the crawl does:

- It records each error screen once, in the saved state (`errorScreens`): what it is, the
  route, the clicks that led there, the line of text that holds the word (masked like any
  value) and the word that matched. The terminal says so once.
- An error screen is a dead end: its buttons are recorded for the test-id worklist but never
  tried (status `error screen`). The click that led there counts as done.
- A state that turns into an error screen by itself is given up at once, with every button
  only it shows: when a click on it fails and the page then shows an error screen on the same
  route, or when a trip to it ends on an error screen (the dialog that opens late). That
  costs one trip, not one per button. States found beyond it are given up the same way when a
  trip to them ends on the error. The home page after login is never given up: an error there
  is listed and the crawl goes on.
- After a crash the crawl logs in afresh, as after a white page, because the overlay covers
  the whole page.
- After a form's main button: a message under a field is validation, so the value ladder goes
  on as before (7.14). An error dialog, a crash, or error words on the page while no field is
  flagged, is an error screen: the form counts as done, and its journey ends there.

Journeys: a journey that ends on an error screen, or goes through a state given up as above,
is written to `journeys/generated/_errors/` under the name it would have had, without the
replay (7.11) because it cannot pass. `autoexplore run` skips `_errors/` like `_retired/` and
`_unverified/`; naming the folder or the file runs it anyway. When a later crawl finds the same
journey without the error, it is written back to `journeys/generated/` and its `_errors/` copy
is removed. A finished crawl of the whole app retires `_errors/` files like the others.

The coverage report's "White pages" section becomes "Error screens", with white pages in it,
and the totals count them. The numbers line (passed on with no app text) gains the count.

Checks: `e2e/habits/error-screens.ts` (B-49, port 3292), a small app with a page whose error
dialog opens late over buttons, an error dialog opened by a button, a page with an error
message, a crash with the webpack overlay, a white page, and a form whose field message holds
an error word. Unit checks for the seed list, the identity of error states, the dead end and
the give-up, the plan and the `_errors/` folder, `run` skipping it, and the coverage section.

### B-50 Generated journeys are named without "-happy" (10 Dec 2026)

The owner asked to drop "happy" from the names of generated journeys. A journey is now
`generated/<area>/<flow>/<variant>.yaml` (`-2`, `-3` for duplicates, as before). Negative
journeys, when they come (7.9), keep their `neg-` part.

The files already written move on the next writing of journeys: every entry of
`.autoexplore/journeys.json` whose file ends in `-happy.yaml` or `-happy-<n>.yaml` is renamed in
place (in `generated/` and `_unverified/`) and the index follows, so the same journey keeps
its file and nothing is written twice or retired. Two cases keep the old name: a copy a person
put in `journeys/manual/` under the old name (it would no longer stand in for the generated
file, and both would run), and a new name that is already taken. `_retired/` is left as it is.

Renames by hand are not recognised, by the owner's choice (10 Dec 2026): a generated file
renamed by hand is written again under the name in the index, and both run. To change a
journey, copy it to the same place under `journeys/manual/` with the same name. Unit checks
in `test/journeys.test.ts` (B-50): new names, the rename of old files and of the index, and
the two cases that keep the old name.

### B-51 init writes the owner's defaults and a sample .env (11 Dec 2026)

The owner sent photos of the four files as they set them up for their own app and asked that
`autoexplore init` write the same defaults, plus a sample `.env`. What changed in the starter
files:

- `autoexplore.config.yaml`: `login page: /`, `first visit to an area: 10 seconds`,
  `accessibility: no` (the comment lists the WCAG levels). The starter login flow opens `/`
  and checks the route `/` to match.
- `explore.seed.yaml`: `entry points: [Accounts, Pay & transfer, Wealth, Services]`,
  `pick one at random: [From, To, Payee, Pay from]`, `try every option: [Choose a card]`. The
  `error words` list of B-49 stays.
- `data-rules.yaml`: the three general rules (amount with invalid values, mobile, email), and
  a commented example of a rule for one screen with neutral values. The screen rules in the
  owner's own file are left out on purpose: they hold the bank's SWIFT code and values from
  the owner's accounts, and the repo never carries the bank's name or data.
- `secrets.local.yaml`: `YOUR_USERNAME` and `YOUR_PASSWORD` in place of empty strings, so it
  is plain what to fill in.
- New `.env.example`, never overwritten, with the lines the owner's team uses:
  `APPLITOOLS_API_KEY=YOUR_API_KEY`, `APPLITOOLS_SERVER_URL=SERVER_URL`,
  `APPLITOOLS_READ_API_KEY=YOUR_API_KEY` (AutoExplore does not read this one today; the
  comment says so), `HTTPS_PROXY=PROXY_URL`, `APPLITOOLS_PROXY_AUTH=negotiate`. The person
  copies it to `.env`. The workspace's `.gitignore` names `.env`, which does not match
  `.env.example`, and the repository's `.gitignore` lets `.env.example` through its `.env.*`
  line, so the sample is committed and the real file is not. `workspaces/mock-bank` gets the
  same file.

A sample value left in place counts as not filled in. A value of the form `YOUR_<WORDS>`, or
exactly `SERVER_URL` or `PROXY_URL`, in a `.env` is skipped, as if the line were not there, so
a copied but half-filled `.env` never sends `SERVER_URL` as a server address. The doctor's
Applitools check names the keys it skipped, never the values. In `secrets.local.yaml`, a
`YOUR_<WORDS>` value (when no `AUTOEXPLORE_...` variable replaces it) makes the doctor's
"Workspace files" check a problem that names the key and the variable that can replace it.
lint does not complain, so a new workspace still lints clean. Unit checks (B-51) in
`test/config.test.ts` (the files init writes and their defaults; the secrets placeholders)
and `test/applitools.test.ts` (the `.env` placeholders are skipped and named).

### B-52 A journey through a form goes on to the end of its flow, and snapshots the filled form (11 Dec 2026)

The owner saw generated journeys that fill a form, press Next, reach the review screen, press
Go back, press Next again, and end on the review screen without Confirm, the one-time password
or the result. They asked that every such journey end on the final screen, with or without
Go back, and that a form be photographed filled in, before its main button is pressed.

**Root cause.** Actions belong to the screen, not to the state (6.4 in ARCHITECTURE, 7.13).
Confirm is clicked once, from the first review state the crawl meets. Go back from that review
leads to the form again, and the filled form is often a new state (a field shown only after a
choice, a button enabled only once the form is valid), so its own form action is new and is
tried: Next leads to the review screen a second time. Either the review is a new state, whose
Confirm counts as done already, so the state looks like a dead end and a journey ends there
(form, Next, review, Go back, Next, review); or it is the first review state, which is on the
journey's own way, so the form action counts as a commit that "ends back where it came from".
Both write the way back as a journey, against D-34, and neither goes on to Confirm. The same
gap ends a journey at the review screen when a second variant of a form (another tab) reaches
a review state of its own: Confirm was done from the first variant's review.

**What changed.** Two rules in planning (`explorer/journeys/plan.ts`), and one in writing:

- **A way back is cut out.** A move that is not a commit and leads to a screen the journey
  already showed earlier (not the one it is on) is a way back: Go back, Cancel, a link to the
  page before, "Make another payment". When the journey later comes back to the screen it
  left that way, the part in between is left out and the journey goes on from its first visit
  of that screen, if the next move is shown there. Form, Next, review, Go back, Next, review,
  Confirm, password, result becomes form, Next, review, Confirm, password, result. When it
  never comes back, or nothing follows, the journey is not written: it is a way back (D-34),
  and the forward journey is written from the first visit.
- **A journey after a form goes on to the end of the flow.** When a journey that went through
  a form would end on a state whose screen goes on elsewhere (a form action or a main button
  shown in this state, done from another state of the same screen, that led to another
  screen), it takes that move and goes on down the tree to the end, as a commit to a known
  review screen already did. So a second variant's review state confirms, enters the
  password and reaches the result too. Ways back are never taken this way.
- **The filled form is photographed.** In a generated journey, a form's fill steps are
  followed by `snapshot: <screen name> (filled)` before the click of its main button, when the
  form had at least one value to fill. The snapshot on arrival stays. In Applitools the name
  becomes its own test, such as `payNowMobile_payNowFilled`. When
  the journey is replayed before it is saved, this snapshot is not compared with the crawl's
  first visit (that was the empty form): it gets the date and time lines and the ignore lines
  of the snapshot of the same state on arrival. Ignore lines kept from an earlier file are
  matched among plain snapshots and among filled snapshots separately, so adding the filled
  snapshot moves no ignore line to the wrong picture.

The crawl itself is unchanged: it still presses Confirm before Go back (B-42) and still tries
Go back once, so coverage lists where it leads. `record` is unchanged: a recorded journey
snapshots each new screen, as before. Unit checks (B-52) in `test/journeys.test.ts`: the
owner's case in both forms (a new review state and the first review state), a second
variant's review that goes on to the result, a way back with nothing after it written as no
journey, and the filled snapshot with its ignore lines. The owner's "back and continue"
observation, on hold since Checkpoint B, is this case.

### B-53 The Applitools batch name and tags can be set in the config (11 Dec 2026)

The owner showed the team's proposed naming standard: a batch per build, named
`[Country]_[ProjectCode]_[BuildNo]`, and tags as `Key=Value` pairs such as `Country=<code>`.
They asked for both as settings. Team, application name (`app names`, `app name`), branch and
test names were already settings (B-46).

Two optional settings under `applitools:`, empty by default, so a config without them uploads
exactly as before:

- `batch name`: empty keeps one batch per journey, named after its title (B-46). When set,
  every journey of one `run` goes into one batch of that name, such as `SG_ABC1_205`: one
  batch id per run, its start time that of the run's first journey. Its sequence name is then
  `autoExplore_<platform>`, the same for every build, so Applitools can follow the builds
  over time. The text is sent as written, after trimming.
- `tags`: properties sent with every test, written as a map (`Country: SG`), as a list of
  `Key=Value` texts (`[Country=SG, Release=R1]`), or as one text the way the standard writes
  them (`Country=SG; Release=R1`). Nothing after `tags:` means none. A key is text without
  `=`; a value is any text. They come after the two built-in properties, `Platform` and `Application Name`, and
  a tag with the same name replaces the built-in one, so `Platform: iOS` wins over `platform`.

`autoexplore init` writes both lines, empty, with a comment. The values are never printed by
`doctor`. Checks (B-53): `test/config.test.ts` (both forms of `tags`, the empty defaults,
wrong entries refused with their line), `test/applitools.test.ts` (`testProperties`: the tags
after the built-in properties, a same-named tag replacing one) and `e2e/habits/applitools.ts`
(the provider with a stand-in SDK in a real browser: one batch per journey by default, one
batch for the run when `batch name` is set, its sequence name, and the tags on every test).

### B-54 Phones and tablets in `browsers`; init writes the owner's browser list and login (11 Dec 2026)

The owner asked for phone and tablet support in `applitools: browsers`, written the way the
team's Storybook config writes it (`iPad portrait`, `iPhone XS portrait`, `Pixel 5 portrait`).
They also asked that `init` write their full browser list and `at once: 15`, on top of the
B-51 and B-53 defaults, and that the starter `login.yaml` and `go-home.yaml` be the ones in
their photos.

- **A phone or tablet in `browsers`.** An entry is either a desktop browser and size, as
  before (`chrome 1440 x 900`), or a device name followed, if wanted, by `portrait` or
  `landscape` (portrait when left out). The device name is one of the Ultrafast Grid's
  device names, such as `iPhone XS`, `iPad`, `Pixel 5` or `Galaxy S20`, in any case and with
  any spacing. Core may not import the Applitools package, so the names are copied into
  `core/config/devices.ts`, and `test/applitools.test.ts` keeps that copy equal to the
  installed package's list: a package update that adds or drops a device fails the check
  until the copy is updated. A name that is not in the list is refused with its line, the
  closest name, and both ways of writing an entry.
- **How a device is drawn.** The grid draws the page in Chrome set up as that device (the
  package's `chromeEmulationInfo`). It is not Safari on a real iPhone; Applitools' real iOS
  devices are left out until the team needs them. Like a desktop browser, each device is its
  own Applitools test with its own baseline environment name: the device name's letters and
  digits, `_` and the orientation, such as `iPhoneXS_portrait`, `iPad_portrait` and
  `Pixel5_portrait`. Classic mode still uses only the laptop's browser.
- **What a device picture can and cannot show.** The grid redraws the page captured in the
  laptop's browser. Layout written in CSS (media queries, which is how Material UI's `sx`
  breakpoints work) adapts to the device. Layout the app chooses in JavaScript from the
  window width (`useMediaQuery`, a menu that becomes a drawer) stays as the laptop drew it.
  Applitools can resize the laptop's browser to each width before it captures
  (`layoutBreakpoints`); that is not switched on, because resizing during a journey can
  change what the page holds. If the owner's phone pictures show the desktop menu, that is
  the setting to add.
- **Time.** Each entry is its own test, so every `snapshot` step is sent once per entry: with
  12 entries, 12 times. The grid draws up to `at once` of them at the same time, but the
  laptop prepares the page once per entry, so a run with 12 entries takes longer than a run
  with one.
- **init's browser list.** `chrome`, `firefox` and `edge`, each at `1440 x 900`,
  `1280 x 720` and `768 x 1024`, then `iPad portrait`, `iPhone XS portrait` and
  `Pixel 5 portrait`, with `at once: 15`. A config that leaves `browsers` or `at once` out
  still gets `[chrome 1440 x 900]` and 5, so configs written before keep uploading as they
  did. `environment name` stays empty: it is refused with more than one browser (B-46).
- **init's login and way home**, from the owner's photos: open `/`, the login screen at
  `/auth`, the username and password by their test ids (`login-form-email-input`,
  `login-form-password-input`), the log in button (`login-form-login-button`), the
  one-time password dialog (`dialog > otp[1]`), its Submit button (`dialog > button[1]`, then
  `text=Submit` as a fallback), and the home screen at `/accountsDashboard`. The way home
  clicks `testid=navbar-link-accounts`. Three changes from the photos: the screen is named
  `Login` and the fields `Username` and `Password`, because the photo's labels carry the
  bank's name, which is never written into this repository; and the username is
  `${login.username}` from `secrets.local.yaml`, never a literal, like the password. The
  one-time password `123124` is kept as the photo writes it, a test environment's fixed
  code; if it should not sit in the file, a line `otp:` under `login:` in
  `secrets.local.yaml` and `with: ${login.otp}` move it there. `text=Submit` gives one lint
  warning (text works in one language only); lint still answers 0.

Checks (B-54): `test/config.test.ts` (device entries in both orientations and any case, the
default orientation, a wrong device name refused with the closest name and its line, the
init template's list, `at once: 15`, and the starter login and way home), `test/applitools.test.ts`
(the copied device list equals the package's, environment names of devices, desktop names
unchanged) and `e2e/habits/applitools.ts` (the provider with a stand-in SDK sends a device as
`chromeEmulationInfo` with its own baseline environment name, and desktop entries as before).

### B-55 A box that must be scrolled to its end before a button turns on (14 Dec 2026)

The owner met a terms and conditions page that another country's app shows right after
login: a box of terms with its own scroll bar, and an Accept button below it that stays off
until the box has been scrolled to its end. Recording it wrote `click: Accept`, because the
recorder heard no scrolling, and a replay then waited for Accept to turn on until the step
timed out ("The element was found but stayed disabled").

- **A new command, `scroll to the bottom`.** With a `target:` it scrolls the box that holds the
  target (the target itself when it scrolls) to its end. Without one it scrolls every box of
  the screen to its end, and the page too: the boxes in the open dialog when one is open,
  otherwise those of the page outside the header, menu and footer. A box is an element whose
  content is taller than it and that scrolls up and down by itself; dropdown lists, menus and
  tooltips that pop up are left out. The scroll is done at once, not smoothly, and is done
  again while the box keeps growing, for a box that loads more text when its end is reached,
  until nothing moves or the step's time runs out. A screen with nothing to scroll passes.
  The `click` after it already waits for its button to turn on, so the journey reads as the
  person did it:

  ```yaml
  - on screen: Terms and conditions
    route: /termsAndConditions
  - scroll to the bottom: Terms and conditions
  - click: Accept
    target: testid=terms-accept
  ```

- **The recorder writes it.** It now hears scrolling. A scroll is written only when it
  mattered: the box (or the page) reached its end, and a button, checkbox, switch or radio
  that was off when the scrolling began is on now, or the next click is on one of those.
  Scrolling to read or to find a button writes nothing, as before. The step gets the box's own
  test id, id or name as its target when it has one, and no target otherwise. Its name is the
  screen's name.
- **The explorer does it too.** A screen whose main button is off, with no field to fill and
  a box not scrolled to its end, is now treated as a form with no fields: the form action
  scrolls the boxes, and when that turned the button on, presses it. Before, such a button was
  noted as disabled and never pressed, so the screens behind it were never reached. In a form
  with fields, a box not at its end is scrolled first, so a checkbox such as "I have read the
  terms" that turns on only after reading can be ticked. Either way the `scroll to the bottom`
  step is written into the journey only when it turned something on. The explorer looks only
  at boxes for this, not at the page: most long pages are not gates, and scrolling them would
  add a step to every long form.
- **A clearer failure.** A click that fails because its button stayed off now says so when a
  box on the screen is not at its end, and suggests adding `scroll to the bottom` before it.
- **The sample bank** has the same page: `terms.user` (password `Demo@1234`) is shown
  "Updated terms and conditions" at `/termsAndConditions` after every login, with the terms
  in a box of their own and Accept off until the box has been scrolled to its end; Accept
  then leads to the home page. `demo.user` never sees it, so every other check and the
  explorer's answer key are unchanged (the page sits with the login pages, which the crawl
  does not count).

Checks (B-55): `test/recorder.test.ts` (the step builder writes `scroll to the bottom` from a
scroll message, with and without a target, and not twice for the same box),
`test/reference.test.ts` (29 commands), and a habit script on a small app and the sample
bank: a recording of the `terms.user` login writes the scroll before `click: Accept` and
replays; the same flow without the scroll fails with the new hint; a scroll that turned
nothing on writes nothing; and a crawl passes a terms gate and a form whose "I have read"
checkbox turns on only after reading, with journeys that replay.

### B-56 A dropdown that opens a dialog to pick from, with a search box and groups (14 Dec 2026)

The owner's "Pay billing organisation" and "Add biller" forms have a To field that looks like
a Material UI dropdown (a `combobox` with the stock Select classes), but pressing it opens a
dialog instead of a list: a title, a search box on top, and groups that open and close
(accordions) holding the organisations as menu items. `explore` could not fill it and asked a
person, which is fine. But what the person did failed on replay:

```yaml
- clear: Search billing organisations
  target: dialog > textbox[1]
- click: Big TV Prepaid
  target:
    - dialog > menu item[2]
    - text=Big TV Prepaid
```

**Why.** A Material UI dropdown opens when the mouse button goes down. The recorder already
knew that, and writes nothing for the press on a dropdown: the option picked from its list
becomes one `select`. Here no list opened, so no `select` was written, and the press that
opened the dialog was never written either. The click on the organisation became a plain
`click` inside a dialog, and emptying the search box became `clear`. A replay therefore looked
for the dialog's search box while no dialog was open. The app marks Biller name and Bill
reference no. as invalid at that moment, so the report blamed "Unexpected validation error",
which hid the real reason ("there is no dialog"). A second weakness: `menu item[2]` counts
items in the open groups only, so it points at another organisation when a group opens or
the list changes.

- **`select` works on such a picker.** After the click on the field, when a dialog opens
  instead of a list and holds options, menu items or list buttons, that dialog is the field's
  list. A new optional line, `search:`, gives the text of the option to pick: it is typed into
  the dialog's search box when it has one, and the option that reads exactly that (case and
  spaces aside) is picked; when none reads exactly that, a single option left after the search
  is picked, otherwise the step fails and lists what the dialog shows. `option:` works too: by
  value, or by position among all the options of the dialog in page order, the ones inside a
  closed group counted. When the option sits in a closed group, the group is opened first.
  The step passes when the dialog has closed after the pick. A `select` needs `option:` or
  `search:`, or both: with both, the search narrows the list and `option:` counts among the
  options left.

  ```yaml
  - select: To
    target: select[1]
    search: Big TV Prepaid
  ```

  `search:` is the one place where an option is found by its words. Options are otherwise
  picked by position or untranslated value (`src/core/adapters/choose.ts`), because their
  words change with the language. The names in such a picker are data, like the text after `with:`,
  so the rule holds: what is typed into a box is written as typed.
- **The recorder writes one `select`.** A press on a dropdown that opens such a dialog,
  followed by a click on one of its options, is written as one `select` on the dropdown,
  named and targeted like any other. Its line is `option: value=...` when the option carries
  a value unique in the dialog, otherwise `search:` with the option's own words when the
  dialog has a search box, otherwise `option:` with its position. What happens inside the
  dialog before the pick writes nothing: typing in the search box, opening groups, scrolling.
  Closing the dialog without a pick writes nothing. The dialog is not a screen of its own, so
  no `on screen` is written for it, as for a dropdown list.
- **`explore` fills it.** Counting a dropdown's options (7.6) and the form filler's `select`
  both work with such a picker, so the form is filled with `option:` like any dropdown, and the
  person is asked only when the form still cannot be passed.
- **The sample bank** has the same field: the Biller field of Pay bills
  (`/payBills`) is now such a picker. It opens "Billers" with a search box and three groups,
  the first one open. Its value and the rest of the form are unchanged, so the explorer's
  answer key is unchanged too.

What the owner's journey should hold instead of the two failing steps is the `select` above,
and the `clear` step goes. A journey recorded again after this change gets it by itself.

Checks (B-56): `test/recorder.test.ts` (the step builder writes the `search:` line, before
`option:` when both are there), `test/parse.test.ts` (`select` with `search:` alone, with both
lines, with neither, and with an empty `search:`), and the habit script
`e2e/habits/picker.ts` on a small app with such a picker (opened when the mouse button goes
down, groups that open and close, a search box, and variants with values and without a search
box): the recorder writes one `select` for a pick after a search, for a pick inside a group it
opened and for Enter on an option, `option: value=...` and `option: 5` in the variants, and
nothing when the pick is given up; a replay picks by search, by position in a shut group and
with a single option left, fails clearly when nothing matches and closes the dialog, and the
old steps fail as the owner's did; a crawl fills the form by itself, counts the dialog's five
options and writes journeys that replay. Exit check `AE` records the sample bank's Pay bills
form with the picker and replays it. The sample bank's own smoke script picks the biller
through the dialog, and its date step was brought up to date with the date picker of B-35.

### B-57 Reports go to git without their pictures (16 Dec 2026)

The owner wants a workspace's reports in git, but not their images. The `.gitignore` that
`init` writes no longer names `reports/`. It names `reports/**/pictures/`,
`reports/**/failures/` and `reports/**/traces/` instead: the snapshots of each run, the
screenshot of each failed journey and the Playwright trace of each failed journey. Failure
screenshots are pictures too, and a trace holds screenshots and copies of the page, so both
stay out with the pictures. `index.html`, `results.json`, `coverage.md`, `stuck.md`,
`testid-worklist.md` and `probe/` are committed. They name screens, fields and buttons, so the
README says to commit them only where the app's page text may go.

`init` never replaces a `.gitignore` that is already there, so a workspace made before this
keeps `reports/` until its owner edits that line. The repository's own `.gitignore` follows
the owner's change on the laptop (`**/reports/**/pictures`), with the failure screenshots and
traces added the same way. The sample bank's workspace keeps ignoring its whole `reports/`:
its reports are test output.

Checks: a unit check in `test/config.test.ts` (B-57) makes a workspace with `init` and asks
git which report files it would leave out.

### B-58 Generated journeys get names that say what they do, and no two share a title (16 Dec 2026)

The owner's crawl of Pay & transfer wrote two journeys that fill no form and both end on
"Successful": one deletes a transfer, the other edits a recipient and then deletes it. A
journey with no form was named after the screen it ends on, so both went into the folder
`successful/` with the same title, and only `-2` told the files apart. Applitools names a test
from the journey's title and the screen, so the two "Successful" pictures got one test name
and one baseline, and each was compared with the other.

The owner agreed to this plan, for new journeys only (16 Dec 2026):

- Flow (the folder): the form the journey fills, as before. With no form, the first screen it
  opens past the area's start page, by a move that is not a tab. The start page is the page
  the last top-menu move led to; a journey that uses no top-menu item starts on the home
  page. Menus do not count, since they are not screens.
- Variant (the file): the tabs and choices, as before; for a journey with no form, then the
  screens it opens after its flow's screen. A part whose words are the area's or the flow's
  is left out, and so is a part said already: the owner's "Pay & Transfer" tab repeated the
  area in nearly every name.
- The title is made from the same parts, so the owner's two journeys are now
  `delete-this-transfer/successful.yaml` ("Delete this transfer, Successful") and
  `edit-this-recipient/delete-recipient-successful.yaml`.
- When a new journey's name is taken, its way is compared with the way of the journey that
  has the name. The way is each move's label and each screen it opens, in order. The first
  entry where they differ is added: `-via-<words>` to the file and `, via <text>` to the
  title. Two journeys whose ways are the same (the same button on two rows) still get `-2`,
  `-3`, and the title gets the same number.
- A known journey keeps its file, as before (B-50), and now also its title, read from its
  file. Without that the new rules would have renamed every existing journey's Applitools
  tests, which the owner did not want. A journey whose file is gone from `generated/`,
  `_unverified/` and `_errors/`, with no copy in `manual/`, was deleted by a person: it is
  named afresh by these rules. That is how the owner moves one old journey to a new name.
- `lint` (for the files it checks) and `run` (for the journeys it runs) warn when a journey
  has the same title as another journey of the same Applitools application, compared in
  camelCase as the test names are. Only while Applitools is switched on, and not with
  `test names: screen only`, where a shared baseline per screen is the point. A person's own
  journeys in `manual/` are covered too: the recorder takes the title from the last part of
  the name, so two recordings can share one.

Picture folders under `reports/<run>/pictures/` are named after the journey's file, so they
follow the new names with no change of their own.

Checks: unit checks in `test/journeys.test.ts` (B-58) plan the owner's two journeys from a
crawl kept in memory and write them under different folders and titles, tell two journeys of
one name apart by the button where their ways split, give `-2` only to the same way, keep a
known journey's file and title, and name a deleted one afresh. Unit checks in
`test/applitools.test.ts` (B-58) group journeys that share test names, and none with
`screen only`. A habit check runs `lint` and `run` on two journeys with one title.

### B-59 One Applitools batch per application, named after the batch name (16 Dec 2026)

With `batch name` set (B-53), a run of everything went into one Applitools batch. The owner
asked for the run's pictures to be split by application instead, each batch named
`<batch name>_<application name>`, and chose a yes/no setting for it, so a run can still go
into one batch (16 Dec 2026).

`applitools: batch per application` (yes or no, default no; `init` writes `no`). With it on
and `batch name` set, the first journey of each application in a run opens that
application's batch: name `<batch name>_<application name>` (`SG_ABC1_205_payOrTransfer`),
sequence `autoExplore_<application name>` as for a journey's own batch, start time that
journey's. Every later journey of the same application goes into the same batch. The
application name is the one the tests carry (`app names`, else the area in camelCase, else
`app name`), so a batch holds exactly one application's tests. With `batch name` empty the
setting does nothing: each journey already has its own batch. Tests, tags and baselines are
unchanged; a batch only groups tests. A resumed run opens new batches, as with B-53.

Checks: a unit check in `test/config.test.ts` (B-59) reads the setting and its default, and
a habit check in `e2e/habits/applitools.ts` (B-59) runs journeys of two areas with the
setting on (one batch per application, with the expected names, ids and sequence names) and
off (one batch for the run, as B-53).

### B-60 One Applitools batch per area: `batch split` (18 Dec 2026)

Two days after B-59 the owner asked to join the batch name with something other than the
application name, and chose the area: one batch per top menu item, where the flow folder
would make too many batches. He picked the format `SG_ABC1_205_payAndTransfer`: the area
folder's words in camelCase, so `_` still separates only the parts of the batch name
standard (18 Dec 2026).

The yes/no of B-59 became a choice, `applitools: batch split`, with `no` (the default: one
batch for the run, B-53), `area` and `application` (B-59). With
`batch name` set:

- `area`: the first journey of each area folder (the first folder under `generated/` or
  `manual/`) opens the run's batch for that area: name `<batch name>_<area in camelCase>`,
  sequence `autoExplore_<area in camelCase>`. The area is the same folder the application
  name comes from, but read as it is on disk, not through `app names`: two areas that map to
  one application still get a batch each.
- `application`: as B-59, `<batch name>_<application name>`.
- A journey outside an area folder (directly in `manual/`, or anywhere else) goes into a
  batch named `<batch name>` alone, sequence `autoExplore_<platform>`.

The same day the owner asked for `batch split: area` in the sample bank's config and in
what `init` writes for a new workspace. The setting's default stays `no`, so a config
without the line behaves as before; while `batch name` is empty, `area` changes nothing.

`batch per application` is no longer a setting. A config that still has it stops with an
error that says what to write instead (`batch split: application`, or `area`), rather than
a "did you mean". With `batch name` empty `batch split` does nothing. Application names,
test names, tags and baselines are unchanged; a batch only groups tests.

Checks: unit checks in `test/config.test.ts` (B-60) read `batch split`, its default, a wrong
value, and the old `batch per application` line with its message; a unit check in
`test/applitools.test.ts` (B-60) for `batchAreaPart`. The B-59 habit section of
`e2e/habits/applitools.ts` now runs `batch split: application`, and a B-60 section runs
`batch split: area` (one batch per area folder, named and sequenced as above, a journey
outside an area in `<batch name>` alone) and `no`.

### B-61 Documents to open before Continue: links with no address, and tabs the app opens (18 Dec 2026)

The owner met a page on the bank, "Read these before you continue", with three documents.
Each has Unread or Read beside it, and Continue turns on only once all three were opened. A
document opens as a PDF in a new tab. His picture of the page's code showed each title as an
`<a>` of Material UI's `Link` with no `href` and no `target`, and the status as a `<div>`
whose text turns from Unread to Read. The tool counted an `<a>` as a link only with an
`href`, so the recorder wrote nothing for these clicks, the explorer never clicked them, and
a replay stopped at a disabled Continue. He chose to build the support (18 Dec 2026).

What changed:

- **A link with no address.** An `<a>` with no `href` is a link when the app's code answers
  its clicks: a React `onClick` on the `<a>` itself, or a pointer cursor of its own (the
  same test as for cards). One that only styles some text is still nothing. Its address is
  empty, so `external links`, `links that open a new tab` and `route:` lines never match it,
  and `target="_blank"` on it means nothing; a `do not click` line with its label or target
  does. `linkPath` gives no address for it (before, it read as the page's own address). The
  recorder writes a `click` for it instead of leaving it out. Text in any `<a>` no longer
  counts as error text on a screen (B-49), as text in a link with an address already did.
- **Tabs the app opens.** The session already closed any other tab the moment it opened, in
  `run`, `explore` and `doctor`, and every step acts on the first tab, so a replay never
  leaves the app's tab. A journey that opened one got a warning; now the step that opened it
  gets a remark instead, and only a tab no step accounts for is a warning, so a journey
  through such a page is not flagged on every run. `record` keeps the tab open for the
  person, behind the app's tab, which comes back to the front; nothing done in it is
  recorded. The tab is closed without waiting for it to load. If an app turned a document
  Read only once its PDF had loaded, that would not do; the owner is checking his.
- **Explore.** A region whose main button is off, with no field, and with links that lead to
  no other page (no address, an empty one or `#...`, not `target="_blank"`) is a form with
  no fields, like the box to scroll of B-55. Filling it clicks each such link once, in page
  order, and keeps the clicks only when they turned the main button (or a field) on. These
  links are not plain actions of the screen, also when it is seen later with the button on:
  clicked one by one, they would leave the button on for the form action, whose journey would
  then miss them. A link on the do-not-click list is not clicked; a click that opens a dialog
  or leaves the page ends the round. Forms with fields are not changed.
- **The sample bank.** Wealth has a seventh card, Savings bonds: "Read these before you
  continue" (`/savingsBonds`) with three documents whose titles are links with no address and
  no test id. Each opens a PDF of the sample bank's own (`public/documents/`) with
  `window.open` and turns Read; Continue turns on once all three are read and leads to "Ready
  to subscribe" (`/savingsBondsReady`). Every visit starts unread. GROUND_TRUTH.md has the
  two screens and the flow.

Not done: anything inside the other tab (a PDF is not read or checked), and documents on a
form that also has fields.

Checks: unit checks in `test/explorer.test.ts` (B-61) for `formOf` and `leadsNowhere` (a
fieldless form with documents; none with the main button on, or for a link with an address
or one that opens a new tab), for `recordState` (documents are no plain actions, also on a
later visit with the button on; a link with an address still is) and for `verdictFor` on a
link with no address (blocked by a label or target line, not by `route:`, `external links`
or `links that open a new tab`); in `test/forms.test.ts` (B-61) for opening documents (in
order, kept only when the main button turned on, a refused one skipped, nothing done with
fields or with the button on, the round ended when the region changed). A habit,
`e2e/habits/documents.ts`, on a tiny app: recording keeps the tabs open and writes the three
clicks but nothing for an `<a>` that only styles text; replay passes with the remarks and one
tab left, and fails on a disabled Continue without the clicks; a crawl passes the form and
its journey replays clean, a do-not-click line for one document leaves the form stuck; a tab
a page opens in a normal session is closed and counted. Exit check AF on the sample bank:
record, replay and `explore --area Wealth` through Savings bonds. The exit checks now count
19 pages reachable without a form and 27 positive journeys; the sample bank's smoke picks the
white page Unit trusts by its new place and visits the documents page.

### B-62 doctor gives a slow login page time (18 Dec 2026)

The owner had to run `doctor` two or three times on the bank laptop: when the login page
took a while to load, a check failed, and the next run passed. Two waits were too short.
"The app answers" fetched the login page with a fixed 8 s limit that ignored the config, and
when it failed every check that needs a page was skipped. The login check ran the login flow
once with the normal `step` wait (15 s by default), so a login form that came later than
that stopped the flow at its first `fill`. The next run passed because the app was warm by
then.

Decision:
- "The app answers" waits up to `first visit to an area` (60 s by default). When the first
  try gets no answer or a status of 500 or more and time is left, it asks once more after
  2 s. Both tries together stay within the limit, so an app that is not running is still
  reported in about 2 s. The check says when the app answered only on the second try, and
  what the first try got (no answer, or the status).
- When the login flow fails, doctor tries it once more if the failure is one a page still
  loading explains: the failing step is in the login flow's own file, at or before the first
  step that types a secret value, and the reason is not "Journey file error" or "Unexpected
  validation error". A login flow that types no secret is tried again only when it stopped
  at its first step. In the second try every step waits up to `first visit to an area`, and
  the checks after it keep that wait.
- No second try after the password was typed. A bank account can lock after a few wrong
  passwords, and a wrong password must not count twice because of doctor.
- The Login lines say what happened: passed on the second try, or failed twice, with the
  first try's file, line, command and reason. Nothing from the page. When it passed on the
  second try, a line says to raise `step` or add the loader to `busy indicators` if runs
  also stop at the login. When it failed twice before the password, the fix says to raise
  `first visit to an area` or add the loader to `busy indicators`, instead of pointing at the
  password.
- Runs and explore are not changed. The owner raised `settle quiet time` and uses
  `busy indicators` for the bank's loading layer, and asked for no extra wait or pause there.

Checks: `test/doctor.test.ts` (B-62) starts a real local HTTP server and tests `askTheApp`. A
503 followed by a 200 gives both statuses, and a 200 at once gives one try. A refused
connection gives two empty answers well before the limit. A server that never answers gives
one empty answer at about the limit, because no time is left for a second try. A first
answer that takes 1.2 s with a 3 s limit gives a 200, so the check waits and does not give
up. The same file tests `mayTryLoginAgain` on a login flow shaped like the sample bank's: it
allows a second try for a failure at the open step, the user name and the password step, and
refuses it after the password, at the last step, in another file, at line 0, and for the
reasons "Journey file error" and "Unexpected validation error". A flow with no secret step
allows a second try only at its first step. A habit, `e2e/habits/doctor-slow.ts`, runs the
real doctor with a real browser against a tiny app in three modes. In "slow login" the login
form appears 4.5 s after load, longer than `step`, on the first two loads only, and doctor
must report Login ok, say it passed on the second try, say to raise `step`, and print no text
from the page. In "slow answer" the first answer to the login page is held 9 s, longer than
the old fixed 8 s, and "The app answers" must be ok. In "wrong password" the login button
leads nowhere, and doctor must report a Login problem with no second try and send exactly one
login attempt. Without the fix, 8 of the 16 unit tests and 4 of the 8 habit checks fail; the
others check that the second try is not made where it must not be, so they pass either way.

### B-63 Explore reads the tabs above a page's `<main>` (18 Dec 2026)

On the owner's bank, a bonds page under Services has a page title and three tabs
(Portfolio, Subscribe, Redeem) above the page's `<main>`. Only the chosen tab's bond cards are
inside `<main>`. `explore` clicked the cards of the first tab and never the tabs, so it never
reached Subscribe. Raising `steps per journey` did not help. The page script read only
`<main>` and the header, nav and footer, so the tabs were never seen. Record and run were not
affected: they look at the whole page.

Decision:
- The page script also reads the page's own part around `<main>`: the outermost ancestor of
  `<main>` that holds no header or footer of the site outside `<main>`. A nav does not stop
  it, because a breadcrumb is a nav, and what is in a nav is still read as the shell. What is
  found there belongs to the page and comes after the items of `<main>`, so their order and
  keys stay the same. Pages whose `<main>` sits right beside the site's header and footer, as
  in most apps and all of the sample bank's other pages, read exactly as before.
- Which tab is chosen is now part of a state's fingerprint. A trial crawl on the sample bank
  showed why: its Subscribe tab shows cards of the same shape as Portfolio, so the click on
  Subscribe looked like "no change", and the Subscribe buttons were then tried from the
  Portfolio tab, where the same place holds View transactions. With the chosen tab in the
  fingerprint, the Subscribe tab is a state of its own, and its way includes the tab click.
  State ids of screens with tabs change, so a crawl saved before this fix should be started
  again with `--fresh` rather than resumed.
- The screen's name, the error words and the region of a form still come from `<main>` alone.
  Not done: an error message or a form above `<main>`.
- The sample bank gets a Bond portfolio page, the last card under Wealth: its breadcrumb,
  title and tabs (no test ids) sit above its own `<main>`, and only the chosen tab's bonds are
  inside. View transactions on Portfolio leads to Bond transactions; Subscribe is only on the
  Subscribe tab and leads to Subscription received; Redeem shows a line of text. Being last,
  it moves no other card. Subscription received is the end of a flow, behind its Subscribe
  request with no fields, like Ready to subscribe after Continue (B-61).

Checks: four unit tests in `test/explorer.test.ts` (B-63) show that two looks that differ only
in the chosen tab have different state ids and the same screen id, and that a look with no
chosen tab keeps its state id whether or not its tabs carry the new field. A habit,
`e2e/habits/tabs-above-main.ts`, runs a real crawl on a tiny app with a header, a footer and a
page container whose breadcrumb, title and three tabs sit above `<main>`, where the first two
tabs show cards of the same shape: the crawl clicks all three tabs, reaches the page behind
the second tab's button, and writes a journey with the tab click before the button that
replays clean; a page whose `<main>` sits beside the header and footer reads as before, and a
stray button outside the page container is not read. Exit check AG runs `explore --area
Wealth` on the sample bank: it reaches Subscription received through the Subscribe tab, the
coverage report lists it, and the journey it wrote replays; AGZ replays that journey with the
sample bank in Chinese. The sample bank's smoke test opens Bond portfolio, clicks the Subscribe
tab and a Subscribe button and sees the result page, in both languages. The exit checks now
count 21 pages reachable without a form and 28 positive journeys. Without the read around
`<main>` the habit and AG fail; without the chosen tab in the state id two of the unit tests,
the habit's journey checks and AG fail.

### B-64 An area whose menu item leads to the home page (30 Dec 2026)

On the owner's bank the page after login (and after the terms page) is the Accounts page, and
the top menu's Accounts item leads back to it. `explore --area "Accounts"` stopped after one
click: "Home: Accounts -> no change", then "Nothing is left to click". The cause: in an area
crawl the home page is outside the area, so everything on it was marked "outside area" and
only the area's menu item was left. That item showed the same page again, so nothing was left
to try. The sample bank does the same: its home is `/accountsDashboard`, its Accounts page.

- When the area's own top menu item leads to the home screen, the crawl notes that the home
  page is the area's start page (`areaAtHome` in the saved crawl), says so in one line, and
  puts the home page's actions it had left out back to be tried. This includes a dialog that
  showed over the home page before the click. Home states found after that are explored like
  any page of the area. The other top menu items stay outside it.
- The home screen and the screens found from it then belong to the area, not to Home: their
  journeys go to `generated/accounts/...` and their Applitools application name is the
  area's (`app names`), as for any other area. A crawl of the whole app is not changed: there
  the home page and what is found from it are still Home.
- What the area crawl follows is not changed: as in every area, a button on its pages that
  leads into another area's pages is followed (on the sample bank the home page's Transfer
  opens Transfer to my accounts, whose Go back opens Pay & transfer).
- The sample bank needs no change: it already opens on its Accounts page.

Checks: unit tests in `test/explorer.test.ts` (B-64) show that the home page's actions and
those of a dialog over it are put back to be tried, that the other menu items stay outside,
and that nothing changes when the click does not show that home is the area. A habit,
`e2e/habits/area-is-home.ts`, runs a real area crawl on a tiny app whose page after login is
the area's own page. Exit check AH does the same with `explore --area` on the sample bank.
Without the fix (`noteAreaAtHome` answering false), three unit tests, 5 of the habit's 8 checks
and AH fail: AH then makes 1 click and writes no journey, as on the owner's bank. With only
the home screen's actions put back, the unit test of the dialog over home fails.

### B-65 Mocks on known journeys: how Part 1 of D-49 is built (30 Dec 2026)

The design is `docs/ARCHITECTURE.md`, section 18. The choices made while building:

- **A module of its own, `src/mocks/`.** It imports only `core`; the runner and the explorer
  import it. `typescript` became a dependency of the engine: `constant.ts` and the team's tests
  are read with its parser, as text, and never run. It is loaded only when mocks are used.
- **Answers through `context.route`, registered only in a session with a mock.** The fixed rule
  of D-49 then holds by construction: a default session has no such route. Service workers are
  blocked in a session with a mock only.
- **One main API per mock.** The team's tests often replace several calls of which one is the
  point. Matching a journey, and "was the mock used", look at that one.
- **All default plays first, then the plays with a mock.** It follows the owner's rule for a
  whole run, not only for one journey, and it keeps the reused login: a play with a mock always
  needs its own fresh login.
- **Calls come from the replay, not from the crawl**, because an app can keep an answer and not
  ask again. The login's and the home page's calls are kept apart, otherwise a mock of a call
  the home page makes would match every journey.
- **The home page is a journey of no clicks** when a mock changes a call it makes. No other
  journey pictures it.
- **A mock that leads elsewhere gets a journey of its own**, `<name>-with-<mock>.yaml`, that
  ends on the screen the mock leads to.
- **`shortest journey` prefers one where the mock changes a text.** The texts of each picture
  are compared as one hash with the default replay, with dates and times left out.
- **What was tried is remembered** in `.autoexplore/mocks.json`, so that a new crawl tries
  only what is new or changed. `--only-mocks` also tries again what failed or was not called,
  because the app itself may have changed.

### B-66 Exploring what a mock brings: how Part 2 of D-49 is built (31 Dec 2026)

The owner approved Part 2 on 31 Dec 2026, after testing Part 1. The design is
`docs/ARCHITECTURE.md`, section 18.6. The choices made:

- **The same crawl, with a state of its own.** `crawlApp` gets a mock, a journey to start from
  and a way to tell what is known. A second crawler would have to learn every fix of the first
  (B-39 to B-64) again.
- **"New" is judged per screen by key, kind and words**, against what the default replay, the
  saved crawl and the other replays showed. The key alone is not enough: "Unblock card" often
  stands exactly where "Block card" stood. Words alone are not enough: amounts and names differ
  with every mock, so numbers and dates are left out and rows of a list count as one.
- **Only what is new is clicked.** Crawling the whole area again under each mock would cost
  the crawl's time once per mock.
- **It starts from the journeys a mock is tried on.** `shortest journey` keeps it cheap;
  `try on: every journey` makes it look on every page that makes the call.
- **Pictures only from the new button onward.** The screens before it already have a picture
  with the same mock, and each picture is a paid check.
- **All mocks are tried first, then explored.** One mock that brings a large new area would
  otherwise use up the budget before the others were tried once.
- **A button with other words ends the try.** "Block card" and "Unblock card" stand in the same
  place with the same test id, so the journey "block the card" would go on under the mock and
  unblock it, under the wrong name. It ends on the screen before; "Unblock card" gets its own.
- **A dialog that a new button opens is always new, and is told by its heading.** The crawl of
  the app's own data knows dialogs by their build only (B-40), which holds in every language.
  Under a mock a Confirm that was wrongly taken for a known one would never be clicked, and
  nobody would notice.
- **Buttons on an error popup are left alone** (the owner's answer, 31 Dec 2026): they mostly go
  back or show the same popup, and there will be many error mocks.
- **An error screen that comes after the new button goes to `_errors/`**, unlike the error a mock
  itself shows: it means that the app's own data has no answer for the new call.

## Alternatives looked at and not chosen

| Option | Why not |
|---|---|
| Per-screen catalog of targets, with journeys using names only (the old P-01) | The owner chose targets on every step (D-25), so that each journey file is complete by itself |
| Python for the engine | Owner chose TypeScript; shares the app's ecosystem and the team's Playwright skills |
| Maestro for web | The owner tried it earlier and said to ignore it (D-27). Its web support is in beta, Chromium only, and it "prioritizes user-visible text", where D-04 uses text only as the last resort. It also has no explorer. Source: https://docs.maestro.dev/get-started/supported-platform/web-browser (read 6 Dec 2026) |
| Gherkin / Cucumber | Sentences need hand-written step code; harder to generate and to keep in sync |
| Crawl by URL list or sitemap | Routes are flat and many screens are reached only through cards and buttons |
| Translation keys as targets | Not exposed in the DOM. Possible later if the app exposes its i18n instance in dev builds |
| Switching the app's mock server to another answer for a call | The server holds one answer per call for everybody who uses it and covers only some calls; the team's own tests swap answers in the browser, with files that already exist (D-49) |
| Writing the mocks into every journey by hand | The owner asked that the tool works out which journey needs which mock (D-49) |
| Reset mock data before each journey | No reset mechanism is confirmed; deletes are soft (D-20) |
