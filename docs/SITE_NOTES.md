# Site notes: what we know about the target app

Sources: 23 photos of the app running on `http://localhost:3000` (taken 4 Dec 2026), and one
read-only look at the public login page of the live site on 6 Dec 2026. Nobody signed in to the
live site and nothing was submitted. These notes exist so future work does not need to re-read
the photos, and so the mock bank can be modelled on the real thing.

**The photos cover only a small part of the app.** The owner shared a few screens as examples.
The real app has many more areas, screens and journeys (the target is 1,500 to 2,000
journeys). Nothing in the tool may assume that the routes and flows listed here are complete.

## 1. Facts from the live login page DOM

| Fact | Evidence | What it means for the tool |
|---|---|---|
| React 18 or newer | `#root` carries a `__reactContainer$…` key | Click handlers can be read from `__reactProps$…` on DOM nodes |
| React Router 7 | `window.__reactRouterVersion` is `7.18.2` | Client-side routing; route changes do not reload the page |
| Material UI with Emotion | Classes like `MuiButton-root` next to `css-15v65ck`; `data-emotion` style tags | `Mui*` classes are safe for recognizing component kinds. `css-*` hashes change per build and must never appear in a target |
| Material UI v5 or v6 | `MuiGrid2-*` classes | Build the mock bank on the same major line so class names match |
| Own design-system layer | `data-uds-*` attributes, custom typography variants (`bodyMd`, `bodyLg`, `note`, `buttonLg`) | Components may differ from stock MUI. Adapters must be checked on the real app |
| Module federation | `remoteEntry.js` for the host and for `web-login`, `web-ofm`, `web-overseas-transfer`; `window.__MF_REMOTE_LOADS__` | Areas load lazily. Expect slower first visits and a white page if a remote fails |
| Username and password inputs have no `id`, no `name`, no test id, no `aria-label` | Only `type`, `maxlength` and a translated `placeholder` | The structural fallback tier is needed on the very first screen: `form > textbox[1]`, `type=password` |
| One test id on the whole page, and it is empty | `data-testid=""` on a layout box | Treat empty test ids as missing and list them in the worklist |
| The login button's `id` sits on an inner `span` | `<button aria-describedby="loginButton"><span id="loginButton">` | When a target hits a non-clickable node, use its nearest clickable ancestor |
| Log in is disabled until both fields are filled | `disabled` attribute on the button | "Main button becomes enabled" is a usable, text-free signal that a form is valid |
| No `<label>` elements | Field labels are plain typography | Human names come from nearby text; nothing links label to input |
| Links open other sites in a new tab | `target="_blank"` to `forms.…` and `www.…` hosts | Never follow off-origin or new-tab links; list them as external |
| Footer links have an empty `href` and a click handler | `href=""`, `target="_blank"` | Classify as external; do not click |
| Hidden iframes for analytics and fraud tools | Three iframes, zero size or hidden | Ignore hidden and off-origin frames |
| Extra scripts: device fingerprint and a "security guard" | `fp-clientlib`, `security-guard.js` | The owner confirmed on 7 Dec 2026 that they cause no trouble for an automated browser on localhost (D-33). `doctor` reports whether they load |
| No language toggle on the login page | Not present in the DOM | The owner says the toggle is before login (D-29), so it sits somewhere this one page view did not show. First runs are English only; the exact place is confirmed when a second language is needed |

## 2. Routes seen in the photos

Routes are flat. A flow's steps do not share a prefix, which is why the explorer follows
clicks and not URL structure.

| Area | Route | Screen heading | Notes |
|---|---|---|---|
| Auth | `/auth/` | Login | Static password on localhost |
| Auth | `/auth/logout` | You have been logged out | "Log in again" button. On the do-not-click list |
| Accounts | `/accountsDashboard` | Good afternoon, | Filter chips, account cards with quick actions |
| Pay & transfer | `/paymentTransfer` | Pay & transfer | Sub-tabs, cards, saved payees table |
| Pay & transfer | `/payNow` | Transfer via PayNow | Four tabs with different fields |
| Pay & transfer | `/reviewAndConfirm/paynow` | Review and confirm | OTP dialog opens on Confirm |
| Pay & transfer | `/transferResult/paynow` | Successful | End screen |
| Pay & transfer | `/transferToOwnAccount` | Transfer to my accounts | Two selects, amount, date picker |
| Pay & transfer | `/transferToOtherAccount` | Transfer to other account | Autocomplete for bank, purpose select |
| Pay & transfer | `/transferOverseas` | Enter payee's details | Long form, breadcrumb three levels deep |
| Wealth | `/wealthHome` | Wealth | Six cards |
| Wealth | `/contributeToSRS` | Contribute to SRS Account | Information page, Go back and Next |
| Wealth | `/contributeToSRS/precapture` | Contribute to SRS Account | Form |
| Wealth | `/investmentsReviewConfirm` | Review and confirm | Same heading as the PayNow review, different route |
| Wealth | `/investmentsAcknowledgement` | Submitted | End screen |
| Services | `/servicesHome` | Services | About twenty cards under section headings |
| Services | `/notificationManage` | Manage notifications | Accordion, radio groups, selects |
| Services | `/servicesChangePassword` | Change password | Three password fields, Save disabled |
| Profile | `/yourDetails` | Your details | Pencil icons to edit each block |

Two example flows, end to end:

```
/accountsDashboard -> /paymentTransfer -> /payNow -> /reviewAndConfirm/paynow -> (OTP dialog) -> /transferResult/paynow
/wealthHome -> /contributeToSRS -> /contributeToSRS/precapture -> /investmentsReviewConfirm -> /investmentsAcknowledgement
```

## 3. Components seen, and what each one asks of the tool

| Component | Where | What the tool must handle |
|---|---|---|
| Top navigation: Accounts, Pay & transfer, Wealth, Services, profile icon, Log out | Every screen | Shell elements, excluded from fingerprints. Log out is never clicked |
| Clickable cards with icon and label | Pay & transfer, Wealth, Services | Found through React `onClick`, not through links |
| Section headings above card groups | Services | Used to name and group elements |
| Tabs with icons | PayNow (Mobile, NRIC/FIN, UEN, VPA); Pay & transfer (Transfer, Pay bills) | Each tab that changes the fields is its own branch |
| Filter chips | Accounts dashboard (All, Deposits, Cards, Loans, Investments) | In-page state; list contents are collapsed in the fingerprint |
| Account cards with quick actions | Accounts dashboard (Transfer, Pay bills, Pay card bill) | Repeated items: explore the first of each shape |
| Table with a three-dot menu per row | Saved payees | Menu opens in a popover; explore the first row only |
| Expanders and inline links | "Show all saved", "Save new payee", "Update transfer limits", "refer here" | In-page or navigation actions; some may be external |
| Select dropdown | From, To, Purpose, country, notification amount | Options chosen by position or internal value |
| Autocomplete | "Enter or select bank/institution" | Type or open, pick by position |
| Date field with calendar icon | "When: Immediate - 04 Dec 2026" | Date adapter; always use relative dates |
| Amount field with helper text | Amount (SGD), "Daily transfer limit left" | Value rules; invalid amounts for negative journeys |
| Password fields with show/hide icon | Change password | Icon buttons inside fields are not explored as actions |
| Fields with format rules in helper text | SWIFT code "8 or 11 alphanumeric characters"; password "8-24 characters" | Value ladder uses the numbers; conditional rule "required if bank country is China" may need the stuck queue |
| Radio groups repeated per section | Manage notifications | Names need the section to be unique: `SMS (Bill payments)` |
| Accordion | Manage notifications | Expand before exploring the content |
| Pencil icon buttons with no text | Your details | Names come from the nearest heading; all need test ids |
| Warning banners | "Beware of scams", "Check your transaction details carefully" | Not interactive; ignored |
| Breadcrumb | Most inner pages | Gives area and flow for naming files, even though routes are flat |
| Main button disabled until the form is valid | Next, Save, Log in | The validity signal |
| Go back / Confirm pair | Review screens | Go back leads to a known screen and is not a new journey |
| OTP dialog: six boxes, Submit, close X | After Confirm | OTP adapter; any digits accepted on localhost |
| Result screens | Successful, Submitted | Buttons lead back to known screens, which marks the end of a journey |
| Footer links | Every screen | External; skipped |

## 4. Things that change on every run

These matter for visual checks and are never used to identify a screen:
the greeting ("Good afternoon,"), reference numbers, timestamps under result cards,
"Immediate - <today's date>", and balances if the mock updates them.

Some photos show a repeating date-and-time watermark across the window. The owner confirmed
on 7 Dec 2026 that the laptop's security software draws it, not the app (D-31). It is not part
of the page, so it should not appear in screenshots taken by the browser. To be confirmed at
Checkpoint A.

## 4a. Facts the owner told us on 7 Dec 2026

| Fact | What it means for the tool |
|---|---|
| The real app has about 300 to 400 screens (D-37) | Crawl limits are set above that; the photos cover only a small part |
| Browser back, refresh and a typed address each log the session out, everywhere in the app after login (D-35, D-42) | After login the tool moves only by clicking. A white page is recorded and followed by a fresh login. No page can be opened by its address |
| The bank's components are not stock Material UI (D-38) | Adapters will need correcting after `doctor` and `probe` are run on the bank machine |
| One login can be reused across the journeys of a run (D-36) | The runner logs in once and returns home by clicking between journeys |
| The language toggle is before login; first runs are English only (D-29) | No second-language run in the first version |
| The bank machine has Node 24 LTS or newer (D-28) | The tool targets Node 24 |
| The fingerprint and "security guard" scripts cause no trouble on localhost (D-33) | Nothing to work around |

## 5. What the mock bank must reproduce

- React 18+, React Router 7, Material UI v6 with Emotion, lazy-loaded areas with a delay.
- A session that ends on a reload, on the back button and on a typed address, like the real
  app is assumed to behave (D-35).
- Its own wrapped versions of the dropdown, date picker and autocomplete, so the adapters are
  not written only for stock Material UI (D-38).
- The routes and flows in section 2, with flat routes and the same step order.
- Every component in section 3.
- About half the elements with a test id; some with an empty test id; a few duplicates.
- Login fields with no id, name or test id, exactly like the live page.
- A language toggle on the login page, before login (English and one other language), to
  prove journeys are language-neutral.
- Several cards that lead to fully white pages, to stand in for missing mock data.
- Values that change every run: reference numbers, timestamps, greeting.
- A soft delete (payee disappears until reload) and one file upload field.
- Flows that are not in the photos, so the tool is tested on screens it was not designed
  around: add, edit and delete payee; pay bills; a multi-step form with a checkbox to accept
  terms.
- Neutral branding ("Demo Bank"). No real bank's name, logo or artwork.
- A written list of every screen and journey it contains, so explorer coverage can be measured.

**Built on 7 Dec 2026.** How each point above was done, and how to run it, is in
`apps/mock-bank/README.md`. The list of screens and journeys is
`apps/mock-bank/GROUND_TRUTH.md`, generated from the app's own source.

## 5a. What building the mock bank showed about the real app's stack

These are facts about React Router 7, React 18 and Material UI 6 that showed up while
building. The real app runs the same versions, so they are worth checking there with `doctor`.

| Seen on the mock | Why it happens | What it means for the tool |
|---|---|---|
| After a click that leads to a lazily loaded page, the address changes at once but the old page stays on screen until the new page is ready. No loader shows unless the app adds one | React Router 7 runs a navigation as a React "transition". React keeps content that is already visible instead of replacing it with a loading placeholder | "The address changed and the page is quiet" does not mean the new page has arrived. Settle also waits for the content to change (ARCHITECTURE 6.5, B-04, R-19) |
| A page that fails while it is being drawn takes the whole app off the screen, top menu included, and leaves an error in the console | The app has no error boundary around that page | A white page may have no menu to click. The only way on is a fresh login (already the rule, D-35) |
| The stock Material UI Select puts the untranslated value of each option in `data-value` | Material UI does this by itself | Options of a stock Select can be picked without text. The bank's own dropdown may not do this: check with `probe` |
| A button that becomes enabled changes colour over about a quarter of a second | Material UI animates the change | A screenshot taken at once can show the button half-grey. Built in Phase 2: every picture is taken with animations and transitions jumped to their end and the text cursor hidden |

## 6. What Checkpoint A showed (7 Dec 2026)

The owner ran `doctor`, recorded and replayed login, go-home and one journey, and ran
`probe --manual --popups` on several pages of the real app on the bank machine. The reports
were shared as photos (each long report in three parts). They hold no page text. What they
showed, and what was done about it (B-34):

| Seen on the real app | What it means for the tool |
|---|---|
| React and Material UI found on every page; click handlers readable | The kind of an element and whether it reacts to clicks can be read as planned |
| Test ids on 9% (Pay & transfer, 5 of 54) to 33% of the elements; an empty test id on every page; two test ids used twice on Pay & transfer | Most targets fall back to roles, places and visible text, so the worklist matters. Empty test ids are treated as missing |
| The top menu is a Material UI tab bar with test ids | The explorer keys top menu items by kind, where they lead and label (B-33), so this needs nothing new |
| Three small icon buttons, one of them disabled and marked `aria-current`, on the page after logging out (`/auth/logout`) | Almost surely the language switch, with the current language disabled (D-29). Not in the logged-in header, which holds the logo, the top menu, a profile icon (a menu with Your details and Change password), Log out, and a round icon at the far right that probe does not count as clickable. The explorer never logs out on purpose, so it never meets them (B-35) |
| Three footer links with an empty `href`, `target="_blank"` and a click handler | Open a new tab. Never clicked by the explorer (already the rule) and now left out by the recorder |
| A link in a journey that leads to another site (`refer here`) was recorded, and the replay stopped on it | The recorder now leaves out clicks on links to another site or a new tab, and says so |
| The six code boxes of the review dialog: numeric keyboard (`inputmode=numeric`), one digit each, `aria-label`, **no maxlength** | Not recognised as a one-time password before. Now a group of 4 to 8 narrow numeric boxes is one OTP field |
| The Pay to cards date field: a read-only input with `inputmode=none`, holding "Immediate - <date>" style text, with a clickable `MuiInputAdornment` (not a button) at its end | Not recognised as a date before, and its adornment was taken for a card. Now a read-only field with a clickable end adornment and a date in it, or a calendar icon, is a date field; the adornment is part of it |
| The open Pay to cards date picker (probe with it open, and the owner's photo) | A dialog with `aria-modal=true` and a label, above the field: a "Select date" heading with the chosen day, a month dropdown and a year dropdown (each opens a grid of months or years), arrows to the months before and after, the week days, and the days of the month as items of one `role=listbox`. Days before today are greyed out. Picking a day closes it. The month dropdown opens a 3 by 4 grid of months and the year dropdown a row of three years (this year and the two after), in place of the days; both grids are clickable elements, not buttons. No `data-timestamp`, and not a Material UI X picker. The tool now reads each day's date from the app's own React data, and an open calendar is no longer a dialog screen (B-35) |
| Fields whose only id is made up by React while the page is drawn (`«r1j»`, `«r1k»` on Pay to cards) | The app runs React 19.0 or 19.1, whose `useId` looks like this. Such ids are never written as targets, and `lint` warns about them (B-35) |
| Each Material UI dropdown has its hidden twin input (`MuiSelect-nativeInput`), listed by probe as "not recognised" | Noise. Probe now leaves it out |
| The Pay to cards dropdown: 10 options, only 5 with a value | Probably group headings. Options marked read-only (`aria-readonly`) or that are list headings count as not enabled |
| `use: chromium` could not start; the installed Chrome was used | Playwright's own browser may not be allowed on the bank machine. `use: chrome` is the safe setting there |
| `fixtures/sample-upload.pdf` missing | `init` now writes a small sample PDF |
| The first `doctor` failed on the login page's first step with "Blank page", and pointed to the secrets file | The base url or login page was wrong. Doctor now points to those two settings when the login page shows nothing |

## 6a. The retest on the bank machine (8 Dec 2026)

The owner tried the Checkpoint A fixes on the bank machine. `lint` warned about the old ids
React makes up; a Pay to cards journey re-recorded with a date gave one `pick date` line, no
calendar screen and no month or year clicks, and replayed; `init` added the sample PDF and
overwrote nothing. The probe of Pay to cards (`probe --manual --popups`, shared as two
photos) showed:

| Seen on the real app | What it means for the tool |
|---|---|
| 18 elements a person can use, 5 with a test id (28%); one empty test id | As before: the worklist matters, and empty test ids count as missing |
| The date field is recognised: calendar button found (the `MuiInputAdornment` at its end), typing not allowed | The B-34 rule works on the bank |
| The calendar opened from the probe: 31 days found, all 31 react to clicks, next and previous month buttons found; it is a `role=dialog` with `aria-modal=true` holding a `role=listbox` of `role=option` days; Escape closes it | The B-35 reading of each day's date works on the bank |
| All 31 days of December counted as pickable, and the first day shows `aria-disabled=false`, although the owner's earlier photo showed the days before today greyed out | The bank seems to grey out past days by colour only. Phase 5 to-do: after a pick, check that the calendar closed or the field changed, and fail with "that day may be greyed out" if not, instead of going on silently |
| The dropdown opened and the tool found its 10 options (5 with a value), but "nothing new appeared on the page" | Its list is already in the page before it opens (kept mounted), so the probe sees no new part. The dropdown adapter does not depend on that, and recording and replay already work. Nothing to change |
| The autocomplete opened a `MuiAutocomplete-popper` with a `role=listbox`; 2 options, none with a value | Options are picked by position or text, as designed |

Checkpoint A is closed.

## 6b. Checkpoint B, first area crawl (8 Dec 2026)

| What was seen | What it means | What the tool does now |
|---|---|---|
| The crawl of "Pay & transfer" logged in, saw the home page, found no top menu and stopped after 0 clicks; the home page's cards were all "outside area" | The pages have no `main` part (targets such as `card[3]` carry no `main >`), and the explorer left out the header of such a page | The header, nav and footer are the shell on every page (B-41). An area crawl that cannot enter its area names the top menu items it found |
| "From" on Pay to cards, listed under `pick one at random`, was never picked | The bank's dropdowns have group headings among their options (10 options, 5 that can be picked); a heading cannot be picked | Every pick is made among the options that can be picked (B-42) |
| The amount and the card number got `Test` | The amount's label does not say "amount"; the currency is beside the value | A currency, a `0.00` placeholder or a decimal keyboard marks an amount; a card number gets a made-up number that passes the Luhn check (B-42) |
| On review screens Go back was pressed every time, Confirm never; the one-time password dialog closed | The crawl took a screen's actions in page order; the dialog opens only once the app answers | Forms and main buttons first; a second look for up to 2 seconds after a main button (B-42) |
| Ask mode said a person was asked, then went on; `--resolve` did not reach the form | After login the app opens the page that was open when the last session ended, and it remembers the last tab (Transfer or Pay bills) between sessions | Login falls back to the go-home flow; paths are replayed step by step with a side step to the right tab (B-42) |
| A Chrome pop-up asked for the office proxy's password before login and on every change of page; unattended crawls failed at login | The app makes requests to other sites, which go through the office proxy | Requests to any host other than the app and localhost are stopped inside the browser (`block other sites: yes`); the proxy password is never needed (B-42) |
| 10 Dec: the crawl of "Pay & transfer" stopped on the home page again, no top menu, 0 clicks; probe showed the four tabs (role `tab`, with test ids, labels in a span) in a tablist inside the AppBar's Toolbar, beside the logo; no nav part, no `main` | The header is drawn a moment after the rest of the page, and the crawl looked once, right after login | After login the crawl waits for the entry points to show in the header, up to the first-visit time, once per run, and says how long it waited (B-43) |
| 10 Dec: the crawl ended at action 91 on "Enter payee's details" with "elementHandle.click: Timeout 15000ms exceeded", an invisible `MuiBackdrop` of `div#menu-` (`MuiPopover-root MuiMenu-root`) taking the click | A dropdown's menu stayed open after its options were counted, and the error of the next click was not caught | A list left open is closed (Escape, then its backdrop) before each dropdown; an error in a form tries it once more, then asks a person or parks it; no error in one action ends the crawl (B-45) |
| 10 Dec: on the first Applitools `doctor`, macOS said "kerberos.node" Not Opened, "Apple could not verify" it | The team's prebuilt `kerberos` file carries the macOS quarantine mark of a downloaded file; the Mac's own `tar` passes the mark on to what it unpacks, and macOS refuses to load a marked native module that Apple has not notarised. npm's own unpacking never sets the mark, so the team's setup never sees this | The file is unpacked by the tool itself, the way npm does, with no mark (B-47). If a block is seen anyway, `doctor` and the run print the two `xattr` commands that clear the mark |
| 10 Dec: the first Applitools trial (one recorded Pay & transfer journey, classic, Playground) matched all 6 checks on its second run; 5 of the 6 pages failed the WCAG 2.1 AA accessibility check, and the application name was `payAndTransfer` | The accessibility result is the app's own design (Applitools checks colour contrast); the team's tests turn on the same check. The name came from the folder because the owner's config had no `app names` lines yet | Nothing to change: an accessibility failure is listed in the report and never fails a journey (`accessibility: no` turns it off). With `Pay & transfer: payOrTransfer` under `app names` the agreed name is used; the next run makes new baselines under it |
| 10 Dec: the rerun of "Pay & transfer" kept going back to Manage GIRO (`/giro/landing`): the page says "Unable to retrieve your GIRO arrangements" and a "Something went wrong / Try again later" dialog opens over it a moment later. Update transfer limits led to `/manageTransferLimit`, where the webpack "Uncaught runtime errors" overlay covered the page, and a journey was written for it | The mock has no data for these pages. The dialog opens after the crawl has looked at the page, so each button under it cost a new trip that ended on the dialog. The overlay is an iframe, so the page did not count as blank | Error screens: error words in a dialog or on the page (configurable, `error words` in the seed), the webpack or Vite overlay, and white pages are recorded once, listed in the coverage report and not explored; a page that turns into one by itself is given up after one trip; their journeys go to `journeys/generated/_errors/`, which `run` skips (B-49). Generated names lost "-happy" at the owner's request (B-50) |
| `explore --area "Accounts"` stopped after 1 click: "Home: Accounts -> no change", 0 actions left | The page after login is the Accounts page, and an area crawl left the home page out | When the area's own top menu item leads to the home page, the home page is the area's start page: its actions are tried and it belongs to the area (B-64) |

## 7. Do-not-click list for the bank (agreed 8 Dec 2026, D-47)

The bank app on localhost runs on a mock server. Nothing leaves the laptop, and changes are
not saved: a deleted payee, a transfer, an edited detail or a new password is not kept. So
the list is the default one that `init` writes, and the owner's `explore.seed.yaml` should
read like this (that workspace holds private journeys and secrets, so no helper reads or
writes it; the owner checks it):

```yaml
do not click:
  - Log out
  - route: /auth/logout
  - external links             # always applied; written only as a reminder
  - links that open a new tab  # always applied; written only as a reminder
```

A label entry matches a whole label, ignoring case and spacing. A `route:` entry also makes
landing on that address count as the end of the session, so the crawl logs in again.

| Stays clickable, on purpose | Why |
|---|---|
| Delete payee and other deletes, Confirm, Submit | Nothing is kept, and these flows are journeys worth having |
| Change password (profile menu and a Services card) | The mock keeps the old password, so a later login still works. Its form has Existing password, New password ("8-24 characters, letters and numbers only, case sensitive") and Confirm new password, each with a show-password eye. Phase 5 fills Existing password from `${login.password}`, never writing a password into a journey |
| Your details: the pencil icons of Personal details, Contact details (email, mobile, home and office numbers), Employment details and Mailing address | Each opens an edit form whose changes are not kept. The pencils have no text, so their names come from the section heading and they head the test-id worklist |

Not needed on the list: back, reload and typed addresses (the tool never uses them after
login), fields and the buttons inside them (never clicked in Phase 4), disabled buttons, the
language switch (only on the page after logging out), and the round icon at the right of the
header (probe does not count it as clickable). Print, Download or Share buttons go on the
list only if the crawl meets one and it causes trouble.
