# Demo Bank: the sample bank

A sample internet-banking website, built only so that AutoExplore can be developed and tested
without the real bank app. It is not a real bank, it talks to no server, and all its data is
invented. It copies how the real app is built and how it behaves, as far as that is known
(`docs/SITE_NOTES.md`).

## Run it

From the `AutoExplore` folder:

```
npm install        once
npm run mock       starts it on http://localhost:3000
```

Log in with username `demo.user` and password `Demo@1234`. Choose English or 中文 on the login
page, before logging in. Stop it with Ctrl+C.

A second user, `terms.user` with the same password, is first shown "Updated terms and
conditions" after every login: the terms sit in a box with its own scroll bar, and Accept
stays off until that box has been scrolled to its end. Accept leads to the home page. It
copies a page of another country's app (DECISIONS B-55). `demo.user` never sees it.

The Biller field of Pay bills looks like a dropdown, but pressing it opens a dialog to pick
from: "Billers", with a search box on top and the billers in three groups that open and
close, the first one open. It copies the owner's "billing organisation" field (DECISIONS
B-56).

The Manage notifications page (Services) is the one page that loads its content from an API.
It reads the file `public/api/notifications/settings.json`, which is the default data. It is
there so that mocks can be tried (`docs/ARCHITECTURE.md`, section 18). With the answers in
`dev-tests/services/mocks/` the page looks different: no section at all, one more section, a
notice that the alerts are paused (with a button "Resume alerts", a dialog and a result
screen), or an error dialog.

`dev-tests/` is a stand-in for a front end's own tests. `autoexplore mocks` reads it as text.
It is never run, and it is not part of the build or the type check.

Port 3000 must be free: the sample bank always uses 3000, like the real app's local build.

To start it in Chinese without clicking the language button, set `VITE_DEFAULT_LANGUAGE=zh`:
`VITE_DEFAULT_LANGUAGE=zh npm run mock` on macOS and Linux. This is how the tool's own checks
prove that the same journey files pass in a second language.

The tool's settings and journeys for this app are in `workspaces/mock-bank/`.

## What to expect when you click around

| You do | What happens | Why |
|---|---|---|
| Reload the page, or type an address | You are back on the login page | The real app ends the session this way (D-35, D-42) |
| Press the browser's back button | "You have been logged out" | Same reason. Use the Go back buttons on the pages instead |
| Open Wealth for the first time | Three dots for about 2.5 seconds | Imitates an area that is downloaded on first use, with a loader of the app's own |
| Open Services for the first time | Nothing seems to happen for about a second, then the page appears | The address changes first and no loader shows. The tool has to cope with that (B-04) |
| Click a card such as Unit trusts or eStatements | A completely white page | Stands in for the many pages of the real app that have no mock data. Reload and log in again |
| Click Insurance on Wealth | A white page, and an error in the browser console | Imitates an area that failed to load. This is on purpose |
| Enter a one-time password | Any six digits work | Like the real app on localhost |
| Delete a payee, or change your details | It is undone after the next login | Nothing is saved anywhere |
| Change the password | A success message, but the login stays `Demo@1234` | Same reason |

## What it contains

Every screen, journey and rule is listed in [GROUND_TRUTH.md](GROUND_TRUTH.md): 32 pages,
12 white pages, 5 dialogs, 25 positive journeys and 62 negative cases. That file is the answer
key the explorer is measured against. It is generated, so do not edit it by hand.

Flows from the owner's photos: PayNow (four tabs), transfer to own account, transfer to
another account, overseas transfer, contribute to SRS, manage notifications, change password,
your details. Flows added so the tool meets screens it was not designed around: save, edit
and delete a payee; pay a bill; upload a document; apply for a card in three steps with a
terms checkbox.

## How it imitates the real app

| The real app | The sample bank |
|---|---|
| React 18, React Router 7, Material UI with Emotion | The same major versions |
| Its own design layer over Material UI | `src/components/ds/`: own dropdown, date picker, text field, autocomplete wrapper and OTP dialog, marked with `data-uds-component` (except the date picker: modelled on the bank's Pay to cards field, it is a read-only field with a clickable calendar icon, and carries no name that says "date" so the hardest case is tested. Its calendar, like the bank's, is a dialog with month and year dropdowns and arrows, whose days are options of a list box with no date attribute, B-35. The OTP boxes, like the bank's, set no maxlength. B-34). Two stock Material UI Selects are left in on purpose (overseas transfer, notifications) |
| Field labels are plain text, not linked to the input | Same: no `<label>`, no `aria-label`, no `id` on the bank's own fields |
| Login fields have no id, name or test id | Same |
| Few test ids; one empty one | About half of the elements have a test id; one is empty; `account-card` is on five elements |
| Cards are plain boxes with a click handler | Most cards are; a few are real buttons |
| Areas load on first use | Each area waits on its first visit after a login: 0.2 to 2.5 seconds |
| Flat addresses | Same addresses as in the photos where known |
| Values that change every run | Greeting, last-login time, reference numbers, timestamps, today's date. Each has a test id (`dashboard-greeting`, `dashboard-last-login`, `transfer-reference`, `transfer-time`, and `line-...` on every value of a review screen), so a journey can leave it out of a snapshot with `ignore:` |
| Several languages | English and Simplified Chinese |
| Links to other sites, hidden frames | Present on the login page and in the footer. They lead nowhere |

## Files

```
src/
  app/screens.ts     the list of every screen: routes and the answer key are built from it
  app/flows.ts       the list of every journey and rule: the answer key is built from it
  app/pages.ts       which page component belongs to which screen
  app/routes.tsx     one route per screen
  app/lazyPage.ts    first-visit delay and loader of each area
  app/session.tsx    the in-memory session and the back-button rule
  app/i18n.tsx       language choice
  components/ds/     the bank's own components
  components/form/   form card, field state
  components/flow/   review and result screens shared by the flows
  components/shell/  top menu and footer
  data/              mock data, field rules, in-memory store
  i18n/strings.ts    every text, in both languages
  pages/             one folder per area
public/              files served as they are: the sample PDFs, and api/ with the notification settings
dev-tests/           a stand-in for a front end's own tests, never run
scripts/             builds GROUND_TRUTH.md
test/                unit tests
e2e/                 browser check
```

## Changing it

To add a screen: add it to `src/app/screens.ts`, write the page under `src/pages/<area>/`,
and register it in `src/app/pages.ts`. Add its texts to `src/i18n/strings.ts` in both
languages. If it starts or extends a journey, or has a rule, add that to `src/app/flows.ts`.
Then:

```
npm run ground-truth   rebuild the answer key
npm run check          type check, lint, unit tests
npm run mock:e2e       browser check
```

The unit tests fail when a listed screen has no page, when a text lacks a language, when a
"bad value" in the answer key is not rejected by the real rule, and when `GROUND_TRUTH.md` is
out of date.

## The browser check

`npm run mock:e2e` starts the sample bank if it is not running, opens the Chrome installed on
the machine without showing a window, and walks every flow of the answer key in English and
then in Chinese with exactly the same steps. The steps never use visible text, which is the
point: it shows that journeys can be written so that the language does not matter. It also
checks the three ways a session ends and both kinds of white page.

| Setting | Effect |
|---|---|
| `SMOKE_HEADED=1` | Show the browser window |
| `SMOKE_SHOTS=1` | Save screenshots to `e2e/output/` |
| `SMOKE_BROWSER=bundled` | Use Playwright's own browser instead of Chrome (first run `npx playwright install chromium`) |

On macOS and Linux: `SMOKE_HEADED=1 npm run mock:e2e`.
