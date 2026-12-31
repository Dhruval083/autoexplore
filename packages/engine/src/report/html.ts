// The run report: one HTML page that opens offline (docs/ARCHITECTURE.md, section 11).
// Styles and the small filter script are inside the page. Failure screenshots are embedded;
// the full-size pictures and traces sit next to the page in the same folder.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { playTitle, totalsOf, type FailureInfo, type JourneyResult, type RunRecord, type StepResult } from './results.js';

export interface ReportOptions {
  workspaceRoot: string;
  /** Folder the report is written to. Pictures and traces are relative to it. */
  reportFolder: string;
  /** Hides secret values in anything that is printed. */
  mask: (text: string) => string;
}

/** At most this many failure screenshots are put inside the page itself. The rest are linked. */
const EMBED_LIMIT = 150;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function time(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${String(Math.round(seconds - minutes * 60)).padStart(2, '0')} s`;
}

function when(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

const STATUS_WORD: Record<string, string> = { passed: 'Passed', failed: 'Failed', blocked: 'Blocked', skipped: 'Skipped', 'not run': 'Not run' };

const STYLE = `
:root { --ok:#1b7f3b; --bad:#b3261e; --warn:#8a5a00; --muted:#5f6368; --line:#dadce0; --soft:#f6f7f9; }
* { box-sizing: border-box; }
body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color:#1f1f1f; margin:0; background:#fff; }
main { max-width: 1100px; margin: 0 auto; padding: 24px; }
h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 32px 0 8px; }
.muted { color: var(--muted); } code, pre { font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace; }
.cards { display:flex; flex-wrap:wrap; gap:12px; margin:16px 0; }
.card { border:1px solid var(--line); border-radius:8px; padding:10px 16px; min-width:110px; }
.card b { display:block; font-size:22px; }
.passed b, .ok { color: var(--ok); } .failed b, .blocked b, .bad { color: var(--bad); } .skipped b, .notrun b, .amber { color: var(--warn); }
table { border-collapse: collapse; width:100%; margin:8px 0; } th, td { text-align:left; padding:6px 10px; border-bottom:1px solid var(--line); vertical-align:top; }
th { font-weight:600; background: var(--soft); }
.filters { margin: 12px 0; display:flex; gap:8px; flex-wrap:wrap; }
.filters button { font: inherit; border:1px solid var(--line); background:#fff; border-radius:16px; padding:4px 14px; cursor:pointer; }
.filters button.on { background:#1f1f1f; color:#fff; border-color:#1f1f1f; }
details.journey { border:1px solid var(--line); border-radius:8px; margin:8px 0; }
details.journey > summary { cursor:pointer; padding:10px 14px; display:flex; gap:12px; align-items:baseline; flex-wrap:wrap; }
details.journey > .body { padding: 4px 14px 14px; border-top:1px solid var(--line); }
.badge { font-size:12px; font-weight:600; border-radius:4px; padding:1px 8px; color:#fff; }
.badge.passed { background: var(--ok); } .badge.failed, .badge.blocked { background: var(--bad); } .badge.skipped, .badge.notrun { background: var(--warn); }
.tag { font-size:12px; border:1px solid var(--line); border-radius:4px; padding:0 6px; color: var(--muted); }
.reason { border-left:4px solid var(--bad); background:#fdf3f2; padding:10px 14px; margin:10px 0; border-radius:0 6px 6px 0; }
.reason h3 { margin:0 0 4px; font-size:16px; color: var(--bad); }
.source { border:1px solid var(--line); border-radius:6px; overflow:auto; background: var(--soft); margin:8px 0; }
.source div { white-space:pre; padding:0 10px; } .source .n { display:inline-block; width:3.2em; color: var(--muted); user-select:none; }
.source .fail { background:#fbd9d6; font-weight:600; } .source .good { background:#dff3e4; } .source .heal { background:#fdeecb; }
img.shot { max-width:100%; border:1px solid var(--line); border-radius:6px; margin:8px 0; }
ul { margin: 4px 0; padding-left: 22px; }
.legend span { display:inline-block; padding:0 8px; margin-right:8px; border-radius:4px; font-size:12px; }
`;

const SCRIPT = `
document.querySelectorAll('.filters button').forEach(function (button) {
  button.addEventListener('click', function () {
    var want = button.getAttribute('data-show');
    document.querySelectorAll('.filters button').forEach(function (other) { other.classList.toggle('on', other === button); });
    document.querySelectorAll('details.journey').forEach(function (item) {
      var show = want === 'all' || item.getAttribute('data-status') === want || (want === 'healed' && item.hasAttribute('data-healed'));
      item.style.display = show ? '' : 'none';
    });
  });
});
`;

/** The "Visual differences" section (docs/ARCHITECTURE.md, section 12). */
function visualSection(run: RunRecord, page: Page): string {
  const visual = run.visual;
  if (!visual || visual.provider !== 'Applitools') {
    return '<p class="muted">Applitools is switched off, or this run said <code>--no-visual</code>, so no visual check was sent. Local screenshots were saved with each <code>snapshot</code> step. A visual difference never fails a journey.</p>';
  }
  const count = (outcome: string): number => visual.results.filter((result) => result.outcome === outcome).length;
  const accessibility = visual.results.filter((result) => result.accessibilityFailed).length;
  const title = (id: string): string => {
    const result = run.results[id];
    return result ? playTitle(result) : id;
  };
  const order = ['different', 'not sent', 'new, not saved', 'new baseline'];
  const word: Record<string, string> = {
    different: '<span class="bad">different</span>',
    'not sent': '<span class="amber">not sent</span>',
    'new, not saved': '<span class="amber">new, not saved</span>',
    'new baseline': '<span class="ok">saved as the baseline</span>',
  };
  const rows = visual.results
    .filter((result) => result.outcome !== 'matched' || result.accessibilityFailed)
    .sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome))
    .map((result) => {
      const what = result.outcome === 'matched' ? '<span class="ok">matched</span>' : (word[result.outcome] ?? esc(result.outcome));
      const extra = [result.accessibilityFailed ? '<span class="bad">accessibility check failed</span>' : '', result.note ? page.t(result.note) : ''].filter((part) => part !== '').join('. ');
      const link = result.url ? `<a href="${esc(result.url)}">open in Applitools</a>` : '';
      return `<tr><td>${page.t(title(result.journey))}</td><td>${page.t(result.snapshot)}</td><td><code>${page.t(result.app)}</code> / <code>${page.t(result.test)}</code> / <code>${page.t(result.environment)}</code></td><td>${what}${extra ? `<br>${extra}` : ''}</td><td>${link}</td></tr>`;
    });
  const summary = `${visual.results.length} visual check${visual.results.length === 1 ? '' : 's'}: ${count('matched')} matched, ${count('different')} different, ${count('new baseline')} saved as new baselines, ${count('new, not saved')} new and not saved, ${count('not sent')} not sent${accessibility > 0 ? `; ${accessibility} failed the accessibility check` : ''}.`;
  return [
    visual.note ? `<div class="reason"><h3>Applitools</h3><div>${page.t(visual.note)}</div></div>` : '',
    `<p class="muted">${summary} A visual difference never fails a journey. Accept the new look in Applitools, or report a bug. Each journey is one batch; the columns give the application, test and environment names Applitools compares by.</p>`,
    rows.length > 0 ? `<table><tr><th>Journey</th><th>Snapshot</th><th>Application / test / environment</th><th>Result</th><th></th></tr>${rows.join('')}</table>` : '',
  ].join('\n');
}

class Page {
  private readonly options: ReportOptions;
  private embedded = 0;

  constructor(options: ReportOptions) {
    this.options = options;
  }

  /** Escapes for HTML and hides secrets. Everything that reaches the page goes through here. */
  t(text: string): string {
    return esc(this.options.mask(text));
  }

  rel(file: string): string {
    const relative = path.relative(this.options.workspaceRoot, file);
    return relative.startsWith('..') ? file : relative.split(path.sep).join('/');
  }

  private shot(failure: FailureInfo): string {
    if (!failure.screenshot) return '<p class="muted">No screenshot could be taken.</p>';
    const link = `<a href="${esc(failure.screenshot)}">Open the full-size screenshot</a>`;
    const small = path.join(this.options.reportFolder, failure.screenshot.replace(/\.png$/, '.jpg'));
    if (this.embedded < EMBED_LIMIT && existsSync(small)) {
      this.embedded += 1;
      const data = readFileSync(small).toString('base64');
      return `<img class="shot" alt="The page when the step failed" src="data:image/jpeg;base64,${data}"><p>${link}</p>`;
    }
    return `<p>${link}</p>`;
  }

  private source(result: JourneyResult): string {
    const failure = result.failure;
    const file = failure?.step.file ?? result.file;
    if (!existsSync(file)) return '';
    const marks = new Map<number, string>();
    for (const step of result.steps) {
      if (step.file === file && step.healed) marks.set(step.line, 'heal');
    }
    if (failure?.lastGoodStep && failure.lastGoodStep.file === file) marks.set(failure.lastGoodStep.line, 'good');
    if (failure) marks.set(failure.step.line, 'fail');
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    const rows = lines.map((line, index) => {
      const mark = marks.get(index + 1);
      return `<div${mark ? ` class="${mark}"` : ''}><span class="n">${index + 1}</span>${this.t(line) || ' '}</div>`;
    });
    const legend = failure
      ? '<p class="legend"><span class="source"><span class="fail">&nbsp;failing step&nbsp;</span></span><span class="source"><span class="good">&nbsp;last good step&nbsp;</span></span></p>'
      : '';
    return `<p class="muted">${this.t(this.rel(file))}</p>${legend}<div class="source">${rows.join('')}</div>`;
  }

  private failure(result: JourneyResult): string {
    const failure = result.failure;
    if (!failure) return '';
    const detail = failure.detail.length > 0 ? `<ul>${failure.detail.map((line) => `<li>${this.t(line)}</li>`).join('')}</ul>` : '';
    const lastGood = failure.lastGoodStep
      ? `<div>Last good step: <code>${this.t(failure.lastGoodStep.label)}</code> (${this.t(this.rel(failure.lastGoodStep.file))}, line ${failure.lastGoodStep.line})</div>`
      : '<div>Last good step: none, the first step failed.</div>';
    const trace = failure.trace
      ? `<div>Trace: <a href="${esc(failure.trace)}">${esc(failure.trace)}</a>. Open it with <code>npx playwright show-trace ${esc(failure.trace)}</code> from the report folder.</div>`
      : '';
    return `<div class="reason"><h3>${esc(failure.reason)}</h3><div>${this.t(failure.message)}</div>${detail}
<div>Failing step: <code>${this.t(failure.step.label)}</code> (${this.t(this.rel(failure.step.file))}, line ${failure.step.line})</div>
${lastGood}${failure.address ? `<div>Address at that moment: <code>${this.t(failure.address)}</code></div>` : ''}${trace}</div>${this.shot(failure)}`;
  }

  private stepRow(step: StepResult, index: number): string {
    const remarks: string[] = [];
    if (step.healed) remarks.push(`<span class="amber">${step.healed.byText ? 'Healed by text' : 'Healed'}</span>: <code>${this.t(step.healed.firstTarget)}</code> did not match, <code>${this.t(step.healed.workedTarget)}</code> did.`);
    if (step.foundByText) remarks.push('<span class="amber">Found by text</span>: works only in the language it was recorded in.');
    for (const remark of step.remarks) remarks.push(this.t(remark));
    if (step.note) remarks.push(`Note: ${this.t(step.note)}`);
    if (step.picture) remarks.push(`<a href="${esc(step.picture)}">picture</a>`);
    const status = step.status === 'passed' ? '<span class="ok">passed</span>' : step.status === 'failed' ? '<span class="bad">failed</span>' : '<span class="amber">skipped</span>';
    const flow = step.flow ? `<span class="tag">${this.t(step.flow)}</span> ` : '';
    return `<tr><td>${index + 1}</td><td>${flow}<code>${this.t(step.label)}</code></td><td>${status}</td><td>${time(step.durationMs)}</td><td>${remarks.join('<br>')}</td></tr>`;
  }

  journey(result: JourneyResult): string {
    const healed = result.steps.some((step) => step.healed || step.foundByText);
    const tags = result.tags.map((tag) => `<span class="tag">${this.t(tag)}</span>`).join(' ');
    const login = result.login === 'fresh' ? 'logged in for this journey' : result.login === 'reused' ? 'reused the login' : 'ran logged out';
    const reason = result.failure ? ` <span class="bad">${esc(result.failure.reason)}</span>` : '';
    const skipped = result.skippedBecause ? `<p>${this.t(result.skippedBecause)}</p>` : '';
    const warnings = result.warnings.length > 0 ? `<p><b>Worth knowing</b></p><ul>${result.warnings.map((line) => `<li>${this.t(line)}</li>`).join('')}</ul>` : '';
    const steps = result.steps.length > 0
      ? `<table><tr><th>#</th><th>Step</th><th>Result</th><th>Time</th><th>Remarks</th></tr>${result.steps.map((step, index) => this.stepRow(step, index)).join('')}</table>`
      : '';
    return `<details class="journey" data-status="${result.status}"${healed ? ' data-healed' : ''}${result.status === 'failed' || result.status === 'blocked' ? ' open' : ''}>
<summary><span class="badge ${result.status}">${STATUS_WORD[result.status] ?? result.status}</span><b>${this.t(playTitle(result))}</b><span class="muted">${this.t(result.id)}</span>${reason}<span class="muted">${time(result.durationMs)}, ${login}</span> ${tags}</summary>
<div class="body">${skipped}${this.failure(result)}${warnings}${this.source(result)}${steps}</div></details>`;
  }
}

export function renderRunReport(run: RunRecord, options: ReportOptions): string {
  const page = new Page(options);
  const totals = totalsOf(run);
  const results = run.plan.map((entry) => run.results[entry.id]);
  const done = results.filter((result): result is JourneyResult => result !== undefined);

  const reasons = new Map<string, number>();
  for (const result of done) {
    if (result.failure) reasons.set(result.failure.reason, (reasons.get(result.failure.reason) ?? 0) + 1);
  }
  const reasonRows = Array.from(reasons.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => `<tr><td>${esc(reason)}</td><td>${count}</td></tr>`)
    .join('');

  const healedRows: string[] = [];
  const textRows: string[] = [];
  const warningRows: string[] = [];
  for (const result of done) {
    for (const step of result.steps) {
      const where = `${page.t(page.rel(step.file))}, line ${step.line}`;
      if (step.healed) {
        healedRows.push(`<tr><td>${page.t(playTitle(result))}</td><td>${where}</td><td><code>${page.t(step.label)}</code></td><td><code>${page.t(step.healed.firstTarget)}</code></td><td><code>${page.t(step.healed.workedTarget)}</code>${step.healed.byText ? ' <span class="amber">healed by text</span>' : ''}</td></tr>`);
      }
      if (step.foundByText) {
        textRows.push(`<tr><td>${page.t(playTitle(result))}</td><td>${where}</td><td><code>${page.t(step.label)}</code></td><td><code>${page.t(step.target ?? '')}</code></td></tr>`);
      }
    }
    for (const warning of result.warnings) warningRows.push(`<tr><td>${page.t(playTitle(result))}</td><td>${page.t(warning)}</td></tr>`);
  }

  const statusLine =
    run.status === 'finished'
      ? `Finished ${when(run.finishedAt)}`
      : run.status === 'paused'
        ? 'Paused. Continue with <code>autoexplore run --resume</code>'
        : run.status === 'stopped'
          ? 'Stopped. Continue with <code>autoexplore run --resume</code>'
          : 'Still running, or interrupted. Continue with <code>autoexplore run --resume</code>';
  const notRun = run.plan.filter((entry) => !run.results[entry.id]);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>AutoExplore run ${esc(run.id)}</title><style>${STYLE}</style></head><body><main>
<h1>Run ${esc(run.id)}</h1>
<div class="muted">${statusLine}. Started ${when(run.startedAt)}. ${page.t(run.selection)}.</div>
<div class="muted">App: ${page.t(run.baseUrl)}. Browser: ${esc(run.browser)}, ${run.headless ? 'no window (headless)' : 'window shown'}. Logged in ${run.logins} time${run.logins === 1 ? '' : 's'}${run.freshLogin ? ' (a fresh login for every journey)' : ''}.</div>
${run.endedEarly ? `<div class="reason"><h3>The run ended early</h3><div>${page.t(run.endedEarly)}</div></div>` : ''}
<div class="cards">
<div class="card"><b>${totals.planned}</b>journeys</div>
<div class="card passed"><b>${totals.passed}</b>passed</div>
<div class="card failed"><b>${totals.failed}</b>failed</div>
<div class="card blocked"><b>${totals.blocked}</b>blocked</div>
<div class="card skipped"><b>${totals.skipped}</b>skipped</div>
<div class="card notrun"><b>${totals.notRun}</b>not run yet</div>
<div class="card"><b>${time(totals.durationMs)}</b>run time</div>
</div>
<p class="muted">Blocked means a shared flow such as the login failed, so the journey itself never started. Skipped means the run ended before the journey's turn.</p>
${reasonRows ? `<h2>Why journeys failed</h2><table><tr><th>Reason</th><th>Journeys</th></tr>${reasonRows}</table>` : ''}

<h2>Journeys</h2>
<div class="filters">
<button class="on" data-show="all">All (${done.length})</button>
<button data-show="failed">Failed (${totals.failed})</button>
<button data-show="blocked">Blocked (${totals.blocked})</button>
<button data-show="passed">Passed (${totals.passed})</button>
<button data-show="skipped">Skipped (${totals.skipped})</button>
<button data-show="healed">With healed or text steps</button>
</div>
${done.map((result) => page.journey(result)).join('\n')}
${notRun.length > 0 ? `<h2>Not run yet (${notRun.length})</h2><ul>${notRun.map((entry) => `<li>${page.t(entry.id)}</li>`).join('')}</ul>` : ''}

<h2>Healed steps (${healedRows.length})</h2>
${healedRows.length > 0
    ? `<p class="muted">The first target of these steps no longer matched and a later one did. The journeys passed. Update the step so its first target works again.</p><table><tr><th>Journey</th><th>File and line</th><th>Step</th><th>Target that failed</th><th>Target that worked</th></tr>${healedRows.join('')}</table>`
    : '<p class="muted">None.</p>'}

<h2>Steps found by visible text (${textRows.length})</h2>
${textRows.length > 0
    ? `<p class="muted">These steps have no text-free target. They work only while the app shows the language they were recorded in. The elements are listed first in reports/testid-worklist.md.</p><table><tr><th>Journey</th><th>File and line</th><th>Step</th><th>Target</th></tr>${textRows.join('')}</table>`
    : '<p class="muted">None.</p>'}

<h2>Visual differences</h2>
${visualSection(run, page)}

<h2>Worth knowing (${warningRows.length})</h2>
${warningRows.length > 0 ? `<table><tr><th>Journey</th><th>What happened</th></tr>${warningRows.join('')}</table>` : '<p class="muted">Nothing.</p>'}
</main><script>${SCRIPT}</script></body></html>
`;
}
