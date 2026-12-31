# YAML command reference

Status: built in Phase 2. The command tables in section 3 and the word lists in section 6 are
written by the tool from its own command registry (`autoexplore commands --write`), between the
`generated` marker comments. Edit the registry, not those parts: a test fails when this page
and the registry disagree, so the page can never drift from what the runner supports. The same
content will be shown in the control center under Help.

This page is written for people who edit journeys by hand, including non-developers.

## 1. The three kinds of file

| File | Lives in | Starts with | Who writes it |
|---|---|---|---|
| Journey | `journeys/generated/`, `journeys/manual/` | `journey:` | Explorer, recorder, guide compiler, or a person |
| Shared flow | `journeys/common/` | `flow:` | A person or the recorder |
| Guide | `guides/` | `guide:` | A person |

There is no separate file that describes screens. Every step carries what the tool needs to
find its element (owner decision D-25), so a journey file is complete by itself.

## 2. A journey, top to bottom

```yaml
journey: PayNow to a mobile number
about: Sends 25.00 SGD by PayNow to a mobile number and checks the result screen.
tags: [pay-and-transfer, paynow, positive]
use: common/login

steps:
  - on screen: Accounts dashboard
    route: /accountsDashboard
  - snapshot
  - click: Pay & transfer
    target: link=/paymentTransfer
  - on screen: Pay & transfer
    route: /paymentTransfer
  - snapshot
  - click: PayNow
    target: testid=paynow-card
  - on screen: Transfer via PayNow
    route: /payNow
  - snapshot
  - click: Mobile
    target: testid=paynow-tab-mobile
  - fill: Mobile no.
    target: name=mobileNumber
    with: +6581234567
  - select: From
    target: testid=paynow-from-account
    option: 1
  - fill: Amount (SGD)
    target: testid=paynow-amount
    with: 25.00
  - fill: Comments (optional)
    target: form > textbox[3]
    with: Test transfer
  - click: Next
    target:
      - form > button[last]
      - text=Next
  - on screen: Review and confirm (PayNow)
    route: /reviewAndConfirm/paynow
  - snapshot
  - click: Confirm
    target: testid=review-confirm
  - on screen: Verify yourself
    target: dialog
  - fill: One-time password
    target: dialog > otp[1]
    with: 123456
  - click: Submit
    target: dialog > button[last]
  - on screen: Transfer result (PayNow)
    route: /transferResult/paynow
  - snapshot: Transfer result (PayNow)
    ignore:
      - testid=transfer-reference
      - testid=transfer-time
```

How to read it:

- Each line starting with `-` is one step, done in order.
- The word before the colon is the command. The words after it are the **name** of the screen
  or element. The name is a label for people. The tool does not use it to find anything, so
  you can reword it.
- The `target:` line under a step tells the tool how to find the element (section 6). Every
  step that touches or checks an element has one. It is one target, or a short list that is
  tried in order.
- Other indented lines give the step more detail, such as `with:` or `option:`.
- `on screen:` has a `route:` line, the address the page must be on. For a dialog it has a
  `target:` line instead.
- Names are in the language the journey was recorded in. Because the tool finds elements
  through targets, the same journey runs when the app is switched to another language. The one
  exception is a `text=` target (section 6): that step works only in the language it was
  recorded in.

| Header line | Needed | Meaning |
|---|---|---|
| `journey:` | yes | The journey's title |
| `about:` | no | One or two sentences for people |
| `tags:` | no | Words used to pick journeys to run, such as `negative` |
| `use:` | yes | Shared flows to run first. One name or a list. Normally `common/login`, which means "make sure I am logged in". Write `use: []` only for a journey that must start logged out, such as a check of the login page itself |
| `run with:` | no | The data the journey is played with, such as `[default, card-empty]`. `default` is the app's own mock server. The other names are mocks from `mocks.yaml`. Without the line: `default` only. See below |
| `steps:` | yes | The steps |
| `meta:` | no | Written by tools (source, path signature, dates). Leave it alone |

**`run with:`: one journey, several answers.** A mock is another answer for a chosen API
call, listed by name in `mocks.yaml`. This line goes under `use:`:

```yaml
use: common/login
run with: [default, card-empty]
```

`run` plays this journey with the app's own data, and again with `card-empty`. All plays with
the app's own data come first. A line with only mocks, such as `run with: [card-error]`, plays
the journey with them alone. `explore` writes this line by itself; you can also edit it.
Names have letters, digits, `-` and `_`. `lint` reports a name that `mocks.yaml` does not have.
`run --no-mocks` uses the default data only. In a generated journey, `explore` may add or take
away names in this line. In `journeys/manual/` no tool changes it. How to make mocks is in
`CLI_COMMANDS.md`, section 3.13.

## 3. Commands

To keep the tables short, the examples below leave out the `target:` line. In a real journey
every step that touches or checks an element has one.

### Moving around

<!-- generated:moving-around start: written by "autoexplore commands --write", do not edit by hand -->
| Command | Detail lines | Example | What it does |
|---|---|---|---|
| `on screen:` | `route:`, `target:` | `- on screen: Review and confirm (PayNow)`<br>`  route: /reviewAndConfirm/paynow` | Waits until the page is quiet, then checks it is the expected screen: the address matches `route:`, and the element in `target:`, if given, is visible. Fails if a different screen appears |
| `open:` |  | `- open: /auth/` | Goes to an address under the app's base URL. Only for the start of the login flow. After login the tool moves by clicking, because typing an address may end the session |
| `use:` |  | `- use: common/accept-terms` | Runs a shared flow at this point |
| `go back` |  | `- go back` | Browser back button. See the warning below |
| `reload` |  | `- reload` | Reloads the page. See the warning below |
<!-- generated:moving-around end -->

**Warning about `go back` and `reload`.** On the bank app the browser's back button and a
reload log the session out. The explorer and the recorder never write these two commands.
While `back and reload log out: yes` is set in the config, `lint` warns about every journey
that uses them. They exist for other apps.

### Doing things

<!-- generated:doing-things start: written by "autoexplore commands --write", do not edit by hand -->
| Command | Detail lines | Example | What it does |
|---|---|---|---|
| `click:` |  | `- click: Next` | Clicks a button, link, card, tab, chip, radio, icon or menu item |
| `fill:` | `with:` | `- fill: Amount (SGD)`<br>`  with: 25.00` | Clears the field and types the value. Also fills all boxes of a one-time password |
| `clear:` |  | `- clear: Comments (optional)` | Empties a field |
| `select:` | `search:`, `option:` | `- select: Purpose`<br>`  option: 3` | Opens a dropdown, autocomplete or radio group and picks an option |
| `select:` with `search:` | `search:`, `option:` | `- select: To`<br>`  search: Big TV Prepaid` | For a dropdown that opens a dialog to pick from: types the words into the dialog's search box, when it has one, and picks the option that reads exactly that. An option inside a closed group is found too. With `option:` as well, picks by position among the options the search left |
| `check:` |  | `- check: I agree` | Turns a checkbox or switch on. Does nothing if already on |
| `uncheck:` |  | `- uncheck: I agree` | Turns it off |
| `pick date:` | `date:` | `- pick date: When`<br>`  date: tomorrow` | Chooses a date in a date picker |
| `upload:` | `file:` | `- upload: Supporting document` | Attaches a file. Without `file:` it uses the sample file from the config |
| `press:` | `target:` | `- press: Escape` | Presses a key: `Enter`, `Escape`, `Tab`, arrow keys. Needs no target: the key goes to wherever the focus is. With a `target:` it is pressed in that element, such as Enter in a search box |
| `hover:` |  | `- hover: Account options` | Moves the mouse over an element |
| `scroll to:` |  | `- scroll to: Mailing address` | Scrolls the element into view. Rarely needed; other commands scroll by themselves |
| `scroll to the bottom` | `target:` | `- scroll to the bottom` | Scrolls every box on the screen, and the page, to its end. For a button that turns on only once a box of text has been read to the end; the click after it waits for that |
| `scroll to the bottom:` | `target:` | `- scroll to the bottom: Terms and conditions` | The same, named. With `target:`, only the box that holds the target |
<!-- generated:doing-things end -->

### Checking things

<!-- generated:checking-things start: written by "autoexplore commands --write", do not edit by hand -->
| Command | Detail lines | Example | Passes when |
|---|---|---|---|
| `on screen:` | `route:`, `target:` | `- on screen: Transfer result (PayNow)`<br>`  route: /transferResult/paynow` | That screen is shown |
| `expect visible:` |  | `- expect visible: Confirm` | The element is shown |
| `expect hidden:` |  | `- expect hidden: Payee address` | The element is not shown |
| `expect enabled:` |  | `- expect enabled: Next` | It can be clicked |
| `expect disabled:` |  | `- expect disabled: Next` | It is greyed out |
| `expect error on:` |  | `- expect error on: Amount (SGD)` | The field is marked as invalid by the app |
| `expect checked:` |  | `- expect checked: SMS (Bill payments)` | The checkbox, switch or radio is on |
| `expect value:` | `is:` | `- expect value: Amount (SGD)`<br>`  is: 25.00` | The field holds that value |
<!-- generated:checking-things end -->

There is no "expect text" command on purpose: text changes with the language.

### Capturing

<!-- generated:capturing start: written by "autoexplore commands --write", do not edit by hand -->
| Command | Detail lines | Example | What it does |
|---|---|---|---|
| `snapshot` |  | `- snapshot` | Saves a screenshot and, when Applitools is switched on, sends a visual check: an Applitools test named after the journey and the current screen, in the journey's own batch. Skipped on a blank page |
| `snapshot:` | `ignore:` | `- snapshot: After choosing UEN` | Same, with your own name. `ignore:` lists targets whose content changes on every run, such as a reference number or a time, so the visual check leaves them out |
| `screenshot` |  | `- screenshot` | Saves a local screenshot only. Never uploads |
<!-- generated:capturing end -->

Pictures are taken and compared only when a journey is run. A visual difference does not fail
the journey: the report lists it separately as a "visual difference".

**Leave out what changes on every run.** A picture is compared with the picture of an earlier
run, so anything that is different every time must be listed under `ignore:`, or every run
shows a difference. Typical cases: a reference number, a time, a greeting that follows the
time of day, and a date that the journey wrote as `today`, `tomorrow` or `in 7 days`.

```yaml
  - snapshot: Transfer result (my accounts)
    ignore:
      - testid=transfer-reference
      - testid=transfer-time
      - form > date[1]
```

`ignore:` takes one target or a list, written like any other target (section 6). In the saved
picture each ignored element is covered by a flat pink box. An ignored element that is not on
the screen is skipped with a remark in the report; it does not fail the step.

The pictures of a run are saved in `reports/<run>/pictures/<journey>/`, numbered in the order
they were taken.

### Waiting

The tool already waits for the page to go quiet after every step: the address has stopped
changing, nothing is still loading, the page has stopped changing and no spinner is showing.
Parts of the app that load slowly the first time get a longer limit by themselves. The
commands below are for the odd cases that remain.

If a page never goes quiet, for example because a banner keeps moving, the step is not failed
for that alone: the report shows a remark on the step and the journey goes on.

<!-- generated:waiting start: written by "autoexplore commands --write", do not edit by hand -->
| Command | Example | What it does |
|---|---|---|
| `wait for:` | `- wait for: Transaction list` | Waits until the element is shown |
| `wait until gone:` | `- wait until gone: Loading spinner` | Waits until the element has disappeared |
| `wait:` | `- wait: 2 seconds` | Waits a fixed time. Avoid where possible |
<!-- generated:waiting end -->

A step that needs longer than usual can also carry its own `timeout:` line (next table).
An `optional: yes` step looks for its element for 2 seconds, or for its own `timeout:`, and is
then skipped.

### Lines a step can have

<!-- generated:step-lines start: written by "autoexplore commands --write", do not edit by hand -->
| Line | Example | Meaning |
|---|---|---|
| `target:` | `target: testid=promo-close` | How the tool finds the element. Needed on every step that touches or checks an element. One target, or a list tried in order. See section 6 |
| `optional:` | `optional: yes` | If the element is not there, skip the step without failing |
| `timeout:` | `timeout: 30 seconds` | Wait longer than usual for this step |
| `note:` | `note: Mock only accepts this payee` | A remark for people. Shown in reports |
<!-- generated:step-lines end -->

<!-- generated:no-target start: written by "autoexplore commands --write", do not edit by hand -->
Steps that need no `target:`: `open`, `use`, `go back`, `reload`, `press`, `scroll to the bottom`, `snapshot`, `screenshot`, `wait`, and `on screen` when it has a `route:`.
<!-- generated:no-target end -->

## 4. Values

| Where | You can write | Meaning |
|---|---|---|
| `with:` | any text or number | Typed exactly as written. `25.00` stays `25.00` |
| `with:` | `${login.username}` | A value from the config or secrets file. Passwords are always written this way |
| `option:` | `1`, `2`, `3` | The first, second, third option in the list |
| `option:` | `first`, `last` | By position |
| `option:` | `value=OTH` | The option whose internal value is `OTH` (does not change with language) |
| `option:` | `random` | A different option each run. The explorer does not write this, because it makes snapshots differ |
| `search:` | `Big TV Prepaid` | Only for a dropdown that opens a dialog to pick from: typed into the dialog's search box, and the option that reads exactly this is picked (B-56) |
| `date:` | `today`, `tomorrow`, `in 7 days`, `in 1 month` | Counted from the day the journey runs, so it never goes out of date |
| `date:` | `2027-01-15` | A fixed date. It will fail once that day has passed |
| `file:` | `fixtures/statement.pdf` | A path inside the workspace |
| `route:` | `/payNow`, `/reviewAndConfirm/*` | An address under the app's base URL. `*` stands for any one part |

Options are picked by position or internal value, not by their text, because option text is
translated. The one exception is `search:`, for a dropdown that opens a dialog with a search
box: there the options are names, such as billers, that a person searches for by their words.
The tool writes the text it saw as a comment so the line is still readable:

```yaml
  - select: Purpose
    target: name=purpose
    option: 3            # Other
```

## 5. Writing rules

- Indent with two spaces, never tabs. Detail lines sit two spaces under their step.
- The name after a command is a label for people. Reword it freely; the tool finds the
  element through `target:` only.
- A step copied from another journey keeps working, because its target travels with it.
- To add a step for an element whose target you do not know, record it:
  `autoexplore record --name <path> --after <journey>` replays that journey, lets you click,
  and writes the new steps with their targets.
- Put a name or value in double quotes when it contains a colon followed by a space, starts
  with a symbol such as `-`, `#`, `*`, `&`, `[`, `{`, or has a `#` after a space:
  `- click: "Step 2: Details"`.
- Everything after ` #` on a line is a comment and is ignored.
- Run `autoexplore lint <file>` after editing. It reports the line and suggests a fix:

```
mobile-happy.yaml, line 14: unknown command "clik". Did you mean "click"?
mobile-happy.yaml, line 19: step "fill: Amount (SGD)" has no target.
  Add a "target:" line under it, or record the step with "autoexplore record".
mobile-happy.yaml, line 31: warning: "text=Next" works only in the language it was recorded in.
```

## 6. Targets

A target tells the tool how to find an element. Every step that touches or checks an element
carries its target in a `target:` line. The table is in order of preference: the explorer and
the recorder always write the highest one that works, and visible text comes last.

| Target | Finds |
|---|---|
| `testid=amount-input` | The element whose test id is `amount-input` |
| `id=loginButton` | The element with that `id` |
| `name=amount` | The form control with that `name` |
| `name=notifyMode value=SMS` | The radio or checkbox with that name and value |
| `link=/payNow` | The link that goes to that address |
| `type=password` | The password field |
| `button[2]`, `textbox[1]`, `card[last]` | The second button, first text box, last card |
| `form > textbox[2]` | The second text box inside the form |
| `dialog` | The open dialog itself |
| `dialog > button[last]` | The last button inside the open dialog |
| `testid=payee-table > row[1] > icon button[1]` | Inside that table, first row, first icon button |
| `text=Next` | The element whose visible text is exactly `Next`. Last resort, used only when nothing above works. Works only in the language it was written in |
| `css=...` | A raw CSS selector, for developers. Never written by the tool; `lint` warns about it |

<!-- generated:target-words start: written by "autoexplore commands --write", do not edit by hand -->
Words usable before `[n]`: `button`, `icon button`, `link`, `card`, `tab`, `chip`, `textbox`, `password`, `select`, `autocomplete`, `date`, `checkbox`, `switch`, `radio`, `otp`, `upload`, `accordion`, `menu item`, `row`.
Words usable as a container: `main`, `form`, `dialog`, `menu`, `table`, `row[n]`, `header`, `nav`.
<!-- generated:target-words end -->

### One target or several

```yaml
  - click: Confirm
    target: testid=review-confirm

  - click: Next
    target:
      - form > button[last]
      - text=Next
```

- A test id, an `id` or a `name` is strong enough to stand alone, so the tool writes it on
  one line.
- When the best target is weaker, the tool writes a short list. The runner tries the entries
  in order. If the first fails and a later one works, the step passes and the report marks it
  as **healed**, with the file and line, so the step can be tidied up. When the one that
  worked is `text=`, the report says "healed by text".
- The first entry is tried alone for one second before the others get a turn, so a fallback
  cannot match something else while the page is still drawing.
- A step whose first or only target is `text=` is reported as "found by text" every time it
  runs.

About `text=`:

- It must match exactly one element of the right kind on the screen, with the same capitals
  and punctuation.
- It breaks when the app is switched to another language, and when the wording changes.
- `lint` shows a warning for every text target, and the test-id worklist lists those elements
  first, so the team knows where a test id is needed most.
- Targets based on placeholder, tooltip or `aria-label` do not exist.

When a test id is renamed in the app, the same target has to change in every journey that
uses it. Re-exploring updates the generated journeys. The command
`autoexplore retarget --from testid=old --to testid=new` changes all journeys in one go.

## 7. Shared flows

```yaml
flow: Log in
steps:
  - open: /auth/
  - on screen: Login
    route: /auth/
  - fill: Username
    target: form > textbox[1]
    with: ${login.username}
  - fill: Password
    target: type=password
    with: ${login.password}
  - click: Log in
    target: id=loginButton
  - on screen: Accounts dashboard
    route: /accountsDashboard
```

Saved as `journeys/common/login.yaml` and pulled in with `use: common/login`. A flow can use
other flows. Changing the login steps here changes them for every journey.

The names `common/login` and `common/go-home` are fixed: the tool looks for exactly these two
files. Other shared flows can have any name. A journey that must start logged out, such as one
that types a wrong password, writes `use: []`; it then gets a browser of its own and does its
own `open:`.

`use: common/login` means "make sure I am logged in". In a run of many journeys the tool logs
in once and keeps that login. When one journey is run alone, it logs in first. After a failed
journey or a white page it logs in again.

A second shared flow takes the tool back to the home screen between journeys, by clicking and
never by typing an address:

```yaml
flow: Go to the home screen
steps:
  - click: Accounts
    target: link=/accountsDashboard
  - on screen: Accounts dashboard
    route: /accountsDashboard
```

Saved as `journeys/common/go-home.yaml`.

## 8. Negative journeys

```yaml
journey: PayNow to a mobile number, amount left empty
tags: [pay-and-transfer, paynow, negative]
use: common/login

steps:
  - on screen: Accounts dashboard
    route: /accountsDashboard
  - click: Pay & transfer
    target: link=/paymentTransfer
  - on screen: Pay & transfer
    route: /paymentTransfer
  - click: PayNow
    target: testid=paynow-card
  - on screen: Transfer via PayNow
    route: /payNow
  - click: Mobile
    target: testid=paynow-tab-mobile
  - fill: Mobile no.
    target: name=mobileNumber
    with: +6581234567
  - select: From
    target: testid=paynow-from-account
    option: 1
  - clear: Amount (SGD)
    target: testid=paynow-amount
  - expect disabled: Next
    target:
      - form > button[last]
      - text=Next
  - on screen: Transfer via PayNow
    route: /payNow
  - snapshot
```

## 9. Guides

A guide is a short list of waypoints. `autoexplore guide <file>` turns it into a full journey
under `journeys/manual/`, with a target on every step.

```yaml
guide: PayNow to a mobile number
use: common/login
go through:
  - Pay & transfer
  - PayNow
  - Mobile
  - fill form
  - Next
  - Confirm
  - fill form
  - Submit
save as: pay-and-transfer/paynow/mobile-happy
```

| Waypoint | Meaning |
|---|---|
| a name, such as `PayNow` | Click the element that shows that text on the page right now |
| `target:` followed by a target | Click the element found by that target. For things with no text, such as an icon button |
| `fill form` | Fill every field on the current screen using the data rules |
| `fill form:` followed by `Field: value` lines | Same, but use these values for the named fields |

```yaml
  - target: testid=profile-menu
  - fill form:
      Amount (SGD): 50.00
      Comments (optional): Rent
```

A guide is the one place where you write only names. The tool looks the name up on the live
page once, while it builds the journey, and writes the best target it can find into the
journey. If a name fits more than one element, it stops and shows the choices.

## 10. Which file wins

1. `journeys/manual/<path>.yaml` replaces `journeys/generated/<path>.yaml` when both exist.
2. To re-record a broken generated journey, save the new one in `manual/` under the same
   path. The generated one is then ignored, and no tool will overwrite the manual one.
3. To go back to the generated version, move or delete the manual file yourself.
