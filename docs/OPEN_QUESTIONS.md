# Open questions and risks

Each question has a default. If the owner does not answer, work proceeds on the default and
the answer can still change it later. When a question is answered, move it to the "Answered"
table further down and record the answer in DECISIONS.md. Question numbers are never reused.

## Questions for the owner

### Needed before Phase 1 (mock bank and skeleton)

Everything needed before Phase 1 is answered (see "Answered" below). One part of Q-04 is still
open, and it has a safe default.

| # | Question | Default if unanswered |
|---|---|---|
| Q-04 | The bank machine has Node 24 LTS or newer (answered). Still open: can it run `npm install` and download Playwright's own browser, or must the tool use the Chrome that is already installed? | Both are supported. `doctor` shows which one works. The installed Chrome is used through `channel: chrome` if the download is blocked |

### Needed before Checkpoint A (first trial on the bank machine)

Nothing open. Q-05 to Q-08 and Q-15 are answered (see "Answered" below).

### Needed before Checkpoint B (first explore on the bank app)

Nothing open. Q-16 and Q-17 are answered (see "Answered" below).

### Needed before Phase 9 (Applitools)

| # | Question | Default if unanswered |
|---|---|---|
| Q-09 | How do today's Playwright tests on the bank laptop reach Applitools: which server URL, and is there a proxy (the photos show a search for "applitools with kerberos")? Do they use the Ultrafast Grid, as the owner expects (D-41)? **The owner will provide this later** (said 7 Dec 2026). Nothing before Phase 9 depends on it | Ultrafast Grid, with the same server URL and proxy settings as the existing tests, supplied by the owner |
| Q-10 | What is the Applitools checkpoint quota? One test per journey means roughly 10,000 checkpoints per full run, many of them the same dashboard. **Owner's view on 7 Dec 2026:** keep it per journey, positive and negative alike, and go according to the quota, which will be confirmed later | One test per journey; add per-screen de-duplication only if the quota requires it |

### Needed before Phase 9: the team's Applitools standard (asked 10 Dec 2026)

The owner shared the design team's Applitools standard (photos of an internal page, 10 Dec
2026). What it says, in short:
- Comparison with the Figma designs happens in Applitools when the app's pictures are uploaded
  with the same application name, test name, baseline environment name and branch name as
  the designs, with the same server and team key. Batch and sequence names do not count for
  the comparison; batch name, team and branch are used to filter.
- Server URL: one constant for every project, `https://eyesapi.applitools.com`.
- Team key: one per person per team, kept in `~/.netrc` as `machine applitools.<team> login
  <team> password <key>`. Never committed. Teams: `playground` (developers try uploads; use
  it for now) and the product team (final pictures, checked by the design testing team).
- Application name: the module, camelCase, no spaces or special characters, starts with a
  letter (`login`, `payOrTransfer`). Given by the design team.
- Batch: one test scenario (one user journey, one or more pictures). Name from code: `FLOW
  NAME_PLATFORM` (the team writes a Jira number first; the owner said to leave it out). Flow
  name unique per module, no special characters; `_` only between the parts.
- Test name: one per picture, camelCase, no spaces or special characters, unique per module
  and per batch (`loginMorning`). Given by the design team.
- Baseline environment name: camelCase, no spaces, one per combination of operating system,
  window size and browser; predefined values only, with a default.
- Sequence name: groups runs for Applitools' charts. Branch name: after the app's baseline is
  approved against Figma it moves to a branch per platform, used for later regressions.
- Filter properties: `Platform` and `Application Name`.

| # | Question | Suggested answer |
|---|---|---|
| Q-18 | One batch per journey and one Applitools test per `snapshot`? | **Yes** (owner, 10 Dec 2026) |
| Q-19 | The platform word for web | **`Web`**, no spaces: camelCase or `_` only |
| Q-20 | The flow name in the batch name | **The journey's title with `_` instead of spaces**, special characters removed, no Jira number: `Pay_to_cards_happy_Web` |
| Q-21 | The application name of each area | **accounts, payOrTransfer, wealth, services** for Accounts, Pay & transfer, Wealth and Services; a table in the config |
| Q-22 | Test names | **The snapshot's name in camelCase** (`transferResultPayNow`), 2, 3 … for a repeat in one journey. Asked again as Q-31 |
| Q-23 | Baseline environment name for web | **`chrome1440x900`** until the design team names it |
| Q-24 | Branch and sequence names | Branch empty for Playground, a setting for later; sequence `autoExplore_<module>` (not objected to) |
| Q-25 | Ultrafast Grid or classic? | **Both, as a setting.** The team's own tests use the Ultrafast Grid (`VisualGridRunner`, 5 at a time), so it stays the default (D-41) |
| Q-26 | Where the key comes from | The team's tests read `APPLITOOLS_API_KEY` from the environment (a git-ignored `.env`); the standard page says `~/.netrc`. Both: the environment first, then `~/.netrc` `machine applitools.<team>` |
| Q-27 | The office proxy | The team's tests send uploads through `HTTPS_PROXY` (`eyes.setProxy`) and log in to the proxy with Kerberos (`APPLITOOLS_PROXY_AUTH=negotiate`), through a patched `@applitools/req` and a prebuilt `kerberos` package for Apple Silicon, kept as two `.tgz` files in their repo because the bank's package mirror lacks them |

The team's own test code (owner's photos of its pull request, 10 Dec 2026) also: checks with
match level `Layout` and the full page; checks accessibility (WCAG 2.1, level AA); does not
save a test with no baseline as a new baseline (the baseline comes from Figma); and closes the
test without failing on a visual difference (as D-32).

| # | Question | Suggested answer |
|---|---|---|
| Q-28 | Server URL | **Answered:** the bank's own host, from `APPLITOOLS_SERVER_URL` in the `.env` on the bank laptop; the committed default stays `https://eyesapi.applitools.com` (owner, 10 Dec 2026) |
| Q-29 | Save new tests as baselines? | **Answered:** yes for Playground, with a setting to turn it off (`save new tests`) |
| Q-30 | The two `.tgz` files | **Answered:** kept out of git, no extra command. Then found: Applitools' own package has Kerberos proxy login since 29 Nov 2026, so only the `kerberos` file is needed, copied once into `vendor/`; the tool unpacks it itself (B-46) |
| Q-31 | Test names: journey and screen (`payToCardsHappy_transferResultPayNow`), or the screen alone as agreed in Q-22? Applitools keeps one baseline per application, test name and environment, so with the screen alone two journeys in one area with a same-named screen share a baseline | **Answered:** journey and screen (owner, 10 Dec 2026). `test names: screen only` keeps the first form |

### Can wait

Nothing open. Q-12 to Q-14 are answered (see "Answered" below).

## Answered

| # | Question | Owner's answer (7 Dec 2026) | Recorded as |
|---|---|---|---|
| Q-01 | Where are targets written: once per screen in a shared file (Option A), or on every step of every journey (Option B)? | Option B: every step carries its own target | D-25 |
| Q-02 | Where should the code be pushed? | Keep it in the local folder for now. The GitHub push starts once the initial code is done | D-26 |
| Q-03 | Is the "Maestro AutoExplore Control" tab in the photos a prototype to build on? | No. It was an earlier experiment with Maestro because it uses YAML. Ignore it | D-27 |
| Q-04, first part | Which Node.js version is on the bank machine? | Node 24 LTS or newer | D-28 |
| Q-05 | Where is the language toggle, and how many languages are there? | The toggle is before login. The first runs are in English only | D-29 |
| Q-06 | The live login page loads a device fingerprint script (`fp-clientlib`) and a protection script (`security-guard.js`). Scripts like these can sometimes notice an automated browser and block the page. Do they cause trouble on localhost? | No trouble on localhost. `doctor` still reports whether they are loaded, as a cheap safety check | D-33 |
| Q-07 | May the `probe` file leave the bank machine? | The owner can take a screenshot or a photo of the file and share that | D-30 |
| Q-08 | Who draws the date-and-time watermark seen in some photos? | The laptop's security software, not the app | D-31 |
| Q-11 | Should a visual difference fail the journey? | No. It is listed separately as a "visual difference" and the journey still counts as passed. The comparison happens only in the runner | D-32 |
| Q-12 | Should "cancel" and "go back" paths become journeys too? | Not for now. Also: on a white page never simulate back or refresh, it logs the session out | D-34, D-35 |
| Q-13 | Is a login needed for every journey, or may one login be reused across a run? | One login can be reused across a run. A journey run alone logs in first | D-36 |
| Q-14 | Roughly how many screens does the real app have? | About 300 to 400 | D-37 |
| Q-15 | Do back and refresh log out only on a white page or anywhere after login, and does a typed address log out too? | All three log out, everywhere in the app | D-42 |
| Q-16 | Does the bank app on localhost keep everything on the laptop? (asked 8 Dec 2026) | Yes: it runs on a mock server and nothing leaves the laptop. Delete steps are fine to run (8 Dec 2026) | D-47 |
| Q-17 | Which other items change how you log in or where codes are sent? (asked 8 Dec 2026) | None matter: the server is a mock, so a new password or changed details are not kept (8 Dec 2026) | D-47 |

## Risks

| # | Risk | Effect | What the design does about it |
|---|---|---|---|
| R-01 | Half the elements have no test id, and the live login page has none on its inputs | Structural targets break when layout changes | Locator ladder with healing; worklist so the team can add ids; a re-explore refreshes the targets in generated journeys |
| R-02 | The bank's components are not stock Material UI (confirmed by the owner, D-38): select, date picker, autocomplete, OTP | Adapters fail on the real app though they pass on the mock | `doctor` gives a first summary of what the tool recognises; `probe` gives the detail, shared as a photo; Checkpoint A comes before the explorer is built; adapters are small and replaceable |
| R-03 | Without AI some forms cannot be passed by rules (conditional fields, values only the mock accepts) | Human help above 5% at first | A person is asked at that moment, or the form is parked in the stuck queue, so the crawl never stalls (D-39); every fix becomes a rule; effort measured at Checkpoint B |
| R-04 | State explosion: tabs, options and lists multiply paths | Crawl takes days or never ends | Shape comparison tells a real variant from a mere value, and options with the same shape are grouped (P-22); repeated-item collapse; option caps; budgets; resumable graph; every decision listed in the coverage report |
| R-05 | Mock data may change as journeys run (deletes, transfers), and one login is shared across a run (D-36) | Journeys pass alone but fail in sequence, or the reverse | On the bank app the mock server keeps no change (D-47), so this applies to the sample bank more than to the bank. Verification replay of each journey with a fresh login; a fresh login after every failed journey; `--fresh-login` to rule the shared session out; report order-dependent failures. A reset hook can be added if the mock gets one |
| R-06 | Applitools connection from the bank laptop (proxy, Kerberos). The Ultrafast Grid uploads the page's HTML and resources, which is more traffic than a picture (D-41) | Snapshots cannot upload | Local screenshot always works; provider is optional; settings reuse the existing tests' setup; classic mode stays available as a fallback |
| R-07 | Applitools volume and false differences from values that change every run | Cost, noise | Ignore regions from the double-visit check, written as `ignore:` lines on `snapshot` steps; optional per-screen de-duplication |
| R-08 | Lazy micro-frontends make first loads slow, or a failed remote looks like a missing mock | False "blank page" reports | Automatic wait-until-quiet; a longer limit for the first visit to each area; a configurable list of the app's own loading indicators; `wait for:`, `wait until gone:` and `timeout:` in journeys (D-40); never a reload; console and network errors recorded beside each blank page |
| R-09 | Bank machine cannot install some packages or browsers | Tool cannot be set up | Owner's approach (7 Dec 2026): see which package is restricted, then solve that one. `doctor` names exactly what failed. The dependency list is kept short; the installed-Chrome option avoids the browser download |
| R-10 | The mock may not validate input | Fewer negative journeys than the 1,500 to 2,000 target assumes | Lenient fields are reported as findings; the count is measured, not promised |
| R-11 | A full sequential run takes 8 to 16 hours (estimate) | Slow feedback | Pause and resume from the same place (ARCHITECTURE 8.1); run by folder, tag or last failures; one login reused across a run (D-36); parallel runs stay possible |
| R-12 | Reading React internals (`__reactProps$`) depends on React's private naming | Card detection could break on a React upgrade | Three other detection sources; a unit test against the mock on each React version |
| R-13 | The mock bank is not the real app | Things pass here and fail there | Three checkpoints on the bank machine, the first one early |
| R-14 | The name on a step is the English label captured once | A renamed button leaves an old name in journeys | Names are labels for people only and do not affect replay; a re-explore refreshes them in generated journeys |
| R-15 | Visible text is the last-resort target (D-04) | A step that depends on text fails when the app is in another language, or when wording changes | Text is used only when nothing else works; every use is reported; those elements head the test-id worklist; the failure reason names the language risk |
| R-16 | Targets are written on every step (D-25), so one element's target is repeated in every journey that touches it | A renamed test id has to be changed in many files | Fallback targets keep runs passing as "healed" meanwhile; a re-explore rewrites generated journeys; the `retarget` command (D-43) changes one target in all journeys at once |
| R-17 | The `probe` report is shared as a photo or screenshot (D-30) | A long report is hard to photograph and read | The report starts with a one-screen summary; lines are short and numbered; `probe` can limit the report to one component |
| R-18 | Back, refresh and a typed address log the session out, everywhere in the app (D-35, D-42) | Every white page costs a fresh login; a page cannot be opened by its address, so `probe <route>` does not work on the bank app | The tool moves by clicking only; a white page is visited once and never again; `probe --after <journey>` and `probe --manual` reach a page by clicking; `doctor` confirms the behaviour on each app |
| R-19 | On a lazily loaded page the address changes before the new page is on screen, and the app may show no loader meanwhile (seen on the sample bank; it is how React Router 7 behaves by default, B-04) | The tool takes the old page for the new one: wrong screen recorded, or a step run against the wrong page | Settle also waits for the page content to change after the address changed (ARCHITECTURE 6.5); the sample bank has areas with and without a loader to test this; `doctor` measures the gap on the bank app |
