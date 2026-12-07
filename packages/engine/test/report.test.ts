import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { workspacePaths, type WorkspacePaths } from '../src/core/config/workspace.js';
import { exitCodeOf, totalsOf, type JourneyResult, type RunRecord, type StepResult } from '../src/report/results.js';
import { suggestTestId, worklistFromRun, worklistMarkdown } from '../src/report/worklist.js';
import { writeRunReport } from '../src/report/write.js';
import { summaryLine } from '../src/runner/run.js';
import { latestRun, listRuns, loadRun, newRunId, saveRun } from '../src/runner/state.js';

let root = '';
let paths: WorkspacePaths;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'autoexplore-report-'));
  paths = workspacePaths(root);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function step(extra: Partial<StepResult>): StepResult {
  return { file: path.join(root, 'journeys', 'manual', 'pay', 'paynow.yaml'), line: 10, label: 'click: Next', command: 'click', status: 'passed', durationMs: 120, remarks: [], ...extra };
}

function journey(id: string, extra: Partial<JourneyResult>): JourneyResult {
  return { id, file: path.join(root, 'journeys', 'manual', `${id}.yaml`), title: id, tags: [], status: 'passed', startedAt: '2026-12-06T10:00:00.000Z', durationMs: 4000, login: 'reused', steps: [], warnings: [], ...extra };
}

function run(results: JourneyResult[], extra: Partial<RunRecord> = {}, notRun: string[] = []): RunRecord {
  const ids = [...results.map((result) => result.id), ...notRun];
  return {
    id: '2026-12-06-1000',
    workspace: root,
    startedAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:01:00.000Z',
    status: 'finished',
    baseUrl: 'http://localhost:3000',
    browser: 'chrome',
    headless: true,
    freshLogin: false,
    selection: 'everything',
    plan: ids.map((id) => ({ id, file: path.join(root, 'journeys', 'manual', `${id}.yaml`) })),
    results: Object.fromEntries(results.map((result) => [result.id, result])),
    logins: 1,
    ...extra,
  };
}

const failed = (id: string): JourneyResult =>
  journey(id, {
    status: 'failed',
    failure: { reason: 'Element not found', message: 'No element matches "testid=next".', detail: ['Typed Demo@1234 before it failed.'], step: { file: path.join(root, 'journeys', 'manual', `${id}.yaml`), line: 12, label: 'click: Next' } },
  });

describe('totals and exit codes', () => {
  it('answers 0 only when every planned journey passed', () => {
    expect(exitCodeOf(run([journey('a', {}), journey('b', {})]))).toBe(0);
    expect(exitCodeOf(run([journey('a', {}), failed('b')]))).toBe(1);
    expect(exitCodeOf(run([journey('a', {}), journey('b', { status: 'blocked' })]))).toBe(1);
    expect(exitCodeOf(run([journey('a', {}), journey('b', { status: 'skipped', skippedBecause: 'x' })]))).toBe(1);
    expect(exitCodeOf(run([journey('a', {})], {}, ['never-run']))).toBe(1);
  });

  it('answers 130 for a run that was paused or stopped', () => {
    expect(exitCodeOf(run([journey('a', {})], { status: 'paused' }, ['b']))).toBe(130);
    expect(exitCodeOf(run([failed('a')], { status: 'stopped' }))).toBe(130);
  });

  it('counts healed steps and steps found by text', () => {
    const healed = step({ healed: { firstTarget: 'testid=gone', workedTarget: 'form > button[last]', byText: false } });
    const healedByText = step({ healed: { firstTarget: 'testid=gone', workedTarget: 'text=Next', byText: true } });
    const byText = step({ foundByText: true, target: 'text=Next', tier: 6 });
    const record = run([journey('a', { steps: [healed, healedByText, byText, step({})] }), failed('b')], { logins: 2 }, ['c']);
    expect(totalsOf(record)).toMatchObject({ planned: 3, passed: 1, failed: 1, notRun: 1, healedSteps: 2, textSteps: 2, durationMs: 8000 });
    expect(summaryLine(record)).toBe('3 journeys: 1 passed, 1 failed, 1 not run yet, 2 healed steps. Logged in 2 times.');
    expect(summaryLine(run([journey('a', {})]))).toBe('1 journey: 1 passed. Logged in 1 time.');
  });
});

describe('the test-id worklist', () => {
  const record = (): RunRecord =>
    run([
      journey('pay/paynow', {
        steps: [
          step({ screen: 'PayNow', label: 'click: Account card', target: 'main > card[2]', tier: 5, kind: 'card', line: 8 }),
          step({ screen: 'PayNow', label: 'fill: Amount (SGD)', target: 'testid=amount-input', tier: 1, kind: 'textbox' }),
          step({ screen: 'PayNow', label: 'click: Next', target: 'text=Next', tier: 6, kind: 'button', foundByText: true, line: 14 }),
          step({ screen: 'PayNow', label: 'click: Next', target: 'text=Next', tier: 6, kind: 'button', foundByText: true, line: 22 }),
          step({ screen: 'Login', label: 'click: Log in', target: 'id=loginButton', tier: 2, kind: 'button' }),
          step({ screen: 'Review', label: 'click: Close', target: 'css=.close', tier: 0, kind: 'icon button' }),
          step({ screen: 'Review', label: 'click: Gone', target: 'main > button[9]', tier: 5, status: 'failed' }),
        ],
      }),
    ]);

  it('lists elements found by text first, then raw CSS, then position, each once', () => {
    const entries = worklistFromRun(record(), root);
    expect(entries.map((entry) => [entry.target, entry.tier])).toEqual([['text=Next', 6], ['css=.close', 0], ['main > card[2]', 5]]);
    expect(entries[0]).toMatchObject({ screen: 'PayNow', label: 'Next', suggestedId: 'paynow-next-button', where: 'journeys/manual/pay/paynow.yaml, line 14' });
  });

  it('writes a page a developer can work through', () => {
    const page = worklistMarkdown(worklistFromRun(record(), root), 'run 2026-12-06-1000');
    expect(page.indexOf('## Found only by visible text (1)')).toBeLessThan(page.indexOf('## Found by position on the screen (1)'));
    expect(page).toContain('| PayNow | Next | button | `text=Next` | `paynow-next-button` | journeys/manual/pay/paynow.yaml, line 14 |');
    expect(worklistMarkdown([], 'run x')).toContain('None.');
  });

  it('proposes readable test ids', () => {
    expect(suggestTestId('Review and confirm (PayNow)', 'Amount (SGD)', 'textbox')).toBe('review-and-confirm-paynow-amount-sgd-textbox');
    expect(suggestTestId('', '', '')).toBe('element');
  });
});

describe('reports and run state on disk', () => {
  const mask = (text: string): string => text.split('Demo@1234').join('********');

  it('writes the page, the results and the worklist, with secrets masked everywhere', () => {
    const record = run([journey('a', { steps: [step({ label: 'fill: Password', remarks: ['typed Demo@1234'] })] }), failed('b')]);
    const written = writeRunReport(record, { workspaceRoot: root, reportsFolder: paths.reports, mask });
    expect(written.html).toBe(path.join(paths.reports, '2026-12-06-1000', 'index.html'));
    for (const file of [written.html, written.json, written.worklist]) {
      expect(existsSync(file)).toBe(true);
      expect(readFileSync(file, 'utf8')).not.toContain('Demo@1234');
      expect(existsSync(`${file}.tmp`)).toBe(false);
    }
    const page = readFileSync(written.html, 'utf8');
    expect(page).toContain('Element not found');
    expect(page).toContain('********');
    expect(page).not.toMatch(/<script[^>]+src=|<link[^>]+href="http/); // opens offline: nothing is loaded from outside
    const results = JSON.parse(readFileSync(written.json, 'utf8')) as RunRecord;
    expect(results.results['b']?.failure?.reason).toBe('Element not found');
  });

  it('escapes text from journeys so a title can never break the page', () => {
    const record = run([journey('a', { title: '<img src=x onerror=alert(1)> & co' })]);
    const written = writeRunReport(record, { workspaceRoot: root, reportsFolder: paths.reports, mask });
    const page = readFileSync(written.html, 'utf8');
    expect(page).not.toContain('<img src=x');
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; co');
  });

  it('saves and reloads a run, newest first', () => {
    saveRun(paths, run([journey('a', {})], { id: '2026-12-05-0900', startedAt: '2026-12-05T09:00:00.000Z' }));
    saveRun(paths, run([failed('a')], { id: '2026-12-06-1000', status: 'paused' }));
    expect(listRuns(paths).map((entry) => entry.id)).toEqual(['2026-12-06-1000', '2026-12-05-0900']);
    expect(latestRun(paths)?.status).toBe('paused');
    expect(loadRun(paths, '2026-12-05-0900')?.results['a']?.status).toBe('passed');
    expect(loadRun(paths, 'never')).toBeUndefined();
  });

  it('gives every run its own id, even two in the same minute', () => {
    const now = new Date(2026, 11, 6, 9, 5);
    expect(newRunId(paths, now)).toBe('2026-12-06-0905');
    saveRun(paths, run([], { id: '2026-12-06-0905' }));
    expect(newRunId(paths, now)).toBe('2026-12-06-0905-2');
    saveRun(paths, run([], { id: '2026-12-06-0905-2' }));
    expect(newRunId(paths, now)).toBe('2026-12-06-0905-3');
  });
});
