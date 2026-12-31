# Stand-in for a front end's own tests

A real front end keeps tests like these next to its code: each one swaps the answer of an API
call for a JSON file, to see another variation of a page. `autoexplore mocks` reads them and
drafts `mocks.yaml` from them (docs/ARCHITECTURE.md, section 18).

**Nothing here is ever run.** The files are read as text, by the tool and by its checks. They are
written the way such tests usually look, and are not part of the sample bank's build or type check.

| File | What it stands for |
|---|---|
| `constant.ts` | The names of the APIs, the response codes and the response texts |
| `test.utils.ts` | The helpers that swap the answers |
| `services/notifications.spec.ts` | Tests of the Manage notifications page |
| `services/mocks/*.json` | The answers they swap in |

The page itself loads `public/api/notifications/settings.json`: the default data.
