// `autoexplore lint`: checks journey, flow and guide files without opening a browser.
// Mistakes in how a file is written come from the parser. The checks here need to know more:
// the workspace settings, the other files, today's date.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveDate } from '../adapters/date.js';
import { flowFile, LOGIN_FLOW, type Workspace } from '../config/workspace.js';
import type { Problem } from '../problems.js';
import { closest, looksGeneratedId } from '../text.js';
import { listYamlFiles, readJourneyFile } from './files.js';
import type { JourneyFile } from './model.js';
import type { ParsedFile } from './parse.js';

function flowNames(workspace: Workspace): string[] {
  return listYamlFiles(workspace.paths.journeys).map((file) => path.relative(workspace.paths.journeys, file).replace(/\.ya?ml$/i, '').split(path.sep).join('/'));
}

/** Warnings and errors that depend on more than the file itself. */
export function inspectJourney(journey: JourneyFile, workspace?: Workspace, today: Date = new Date()): Problem[] {
  const problems: Problem[] = [];
  const add = (line: number, severity: Problem['severity'], message: string, hint?: string): void => {
    problems.push({ file: journey.file, line, severity, message, ...(hint ? { hint } : {}) });
  };
  const missingFlow = (name: string, line: number): void => {
    if (!workspace || existsSync(flowFile(workspace.paths, name))) return;
    const near = closest(name, flowNames(workspace));
    add(line, 'error', `the shared flow "${name}" does not exist.${near ? ` Did you mean "${near}"?` : ''}`, `It is looked for at journeys/${name}.yaml.`);
  };

  for (const name of journey.use) missingFlow(name, 1);
  const logsOut = workspace?.config.app.backAndReloadLogOut ?? false;
  const logsIn = journey.use.includes(LOGIN_FLOW);
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  for (const step of journey.steps) {
    for (const entry of [...step.targets, ...step.ignore]) {
      if (entry.target.tier === 6) add(entry.line, 'warning', `"${entry.target.raw}" works only in the language it was recorded in.`);
      if (entry.target.tier === 0) add(entry.line, 'warning', `"${entry.target.raw}" is a raw CSS selector. Prefer a test id, an id, a name or a position.`);
      const made = entry.target.segments.find((segment) => segment.type === 'id' && looksGeneratedId(segment.value));
      if (made) {
        add(entry.line, 'warning', `"${entry.target.raw}" is an id the app makes up while the page is drawn, so it can change.`, 'Record the step again, or ask for a test id: the recorder no longer writes such ids (B-35).');
      }
    }
    if (logsOut && (step.command === 'go back' || step.command === 'reload')) {
      add(step.line, 'warning', `"${step.command}" logs the session out on this app ("back and reload log out: yes" in the config).`);
    }
    if (logsOut && logsIn && journey.kind === 'journey' && step.command === 'open') {
      add(step.line, 'warning', '"open" types an address, which logs the session out on this app. After login, move by clicking.');
    }
    if (step.command === 'use') missingFlow(step.name.trim(), step.line);
    if (step.command === 'pick date') {
      const text = step.details['date'] ?? '';
      const date = /^\d{4}-/.test(text.trim()) ? resolveDate(text, today) : undefined;
      if (date && date < startOfDay) add(step.detailLines['date'] ?? step.line, 'warning', `the date ${text.trim()} has passed, so this step will fail.`, 'Use "today", "tomorrow" or "in 7 days" to keep the journey working.');
    }
    if (step.command === 'upload' && workspace && step.details['file'] !== undefined) {
      const file = path.resolve(workspace.paths.root, step.details['file'].trim());
      if (!existsSync(file)) add(step.detailLines['file'] ?? step.line, 'error', `the file "${step.details['file'].trim()}" does not exist in the workspace.`);
    }
    if (workspace) {
      for (const key of ['with', 'is']) {
        const text = step.details[key];
        if (text === undefined) continue;
        for (const message of workspace.values.missing(text)) add(step.detailLines[key] ?? step.line, 'error', message);
      }
    }
  }
  return problems;
}

export interface LintedFile {
  file: string;
  parsed: ParsedFile;
  problems: Problem[];
}

/** Reads and checks one file. */
export function lintFile(file: string, workspace?: Workspace): LintedFile {
  const parsed = readJourneyFile(file);
  const extra = parsed.journey ? inspectJourney(parsed.journey, workspace) : [];
  const problems = [...parsed.problems, ...extra].sort((a, b) => a.line - b.line);
  return { file, parsed, problems };
}
