// The test-id worklist: elements that need a test id (docs/ARCHITECTURE.md, section 6.3).
// Elements found only by their visible text come first, because they break when the app is
// shown in another language.
import path from 'node:path';
import type { RunRecord } from './results.js';

export interface WorklistEntry {
  screen: string;
  label: string;
  kind: string;
  /** How it is found today. */
  target: string;
  tier: number;
  suggestedId: string;
  /** Where the step is written. */
  where: string;
}

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A test id to propose, such as `paynow-next-button`. */
export function suggestTestId(screen: string, label: string, kind: string): string {
  const parts = [slugOf(screen), slugOf(label), slugOf(kind)].filter((part) => part !== '');
  return parts.join('-') || 'element';
}

/** Collects, from a run, every element that was found by structure or by text. */
export function worklistFromRun(run: RunRecord, workspaceRoot: string): WorklistEntry[] {
  const seen = new Map<string, WorklistEntry>();
  for (const entry of run.plan) {
    const result = run.results[entry.id];
    if (!result) continue;
    for (const step of result.steps) {
      if (step.status !== 'passed' || step.target === undefined || step.tier === undefined) continue;
      if (step.tier !== 0 && step.tier < 5) continue;
      const name = step.label.includes(': ') ? step.label.slice(step.label.indexOf(': ') + 2) : step.label;
      const screen = step.screen ?? '';
      const key = `${screen}|${step.target}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        screen,
        label: name,
        kind: step.kind ?? '',
        target: step.target,
        tier: step.tier,
        suggestedId: suggestTestId(screen, name, step.kind ?? ''),
        where: `${path.relative(workspaceRoot, step.file).split(path.sep).join('/')}, line ${step.line}`,
      });
    }
  }
  const order = (tier: number): number => (tier === 6 ? 0 : tier === 0 ? 1 : 2);
  return Array.from(seen.values()).sort((a, b) => order(a.tier) - order(b.tier) || a.screen.localeCompare(b.screen) || a.label.localeCompare(b.label));
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function worklistMarkdown(entries: readonly WorklistEntry[], source: string): string {
  const lines = [
    '# Elements that need a test id',
    '',
    `Source: ${source}. This list covers only the steps that ran. The explorer adds the rest of the app once it is built.`,
    '',
  ];
  const sections: Array<[string, WorklistEntry[], string]> = [
    ['Found only by visible text', entries.filter((entry) => entry.tier === 6), 'These break when the app is shown in another language. They need a test id first.'],
    ['Found by a raw CSS selector', entries.filter((entry) => entry.tier === 0), 'Written by hand. A test id would be sturdier.'],
    ['Found by position on the screen', entries.filter((entry) => entry.tier === 5), 'These break when the layout of the screen changes.'],
  ];
  for (const [title, list, why] of sections) {
    lines.push(`## ${title} (${list.length})`, '');
    if (list.length === 0) {
      lines.push('None.', '');
      continue;
    }
    lines.push(why, '', '| Screen | Element | Kind | Found today by | Suggested test id | Step |', '|---|---|---|---|---|---|');
    for (const entry of list) {
      lines.push(`| ${cell(entry.screen)} | ${cell(entry.label)} | ${cell(entry.kind)} | \`${cell(entry.target)}\` | \`${entry.suggestedId}\` | ${cell(entry.where)} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
