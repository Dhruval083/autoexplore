// Run state on disk: what makes pause and resume work (docs/ARCHITECTURE.md, section 8.1).
// The record of a run is saved after every journey, in .autoexplore/runs/<run-id>/run.json.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { WorkspacePaths } from '../core/index.js';
import { writeWhole, type RunRecord } from '../report/index.js';

function runsFolder(paths: WorkspacePaths): string {
  return path.join(paths.state, 'runs');
}

function recordFile(paths: WorkspacePaths, id: string): string {
  return path.join(runsFolder(paths), id, 'run.json');
}

/** A new run id from the local date and time, such as 2026-12-07-0930. */
export function newRunId(paths: WorkspacePaths, now: Date = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const base = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
  let id = base;
  for (let count = 2; existsSync(path.join(runsFolder(paths), id)) || existsSync(path.join(paths.reports, id)); count += 1) {
    id = `${base}-${count}`;
  }
  return id;
}

export function saveRun(paths: WorkspacePaths, run: RunRecord): void {
  run.updatedAt = new Date().toISOString();
  mkdirSync(path.dirname(recordFile(paths, run.id)), { recursive: true });
  writeWhole(recordFile(paths, run.id), `${JSON.stringify(run, null, 2)}\n`);
}

export function loadRun(paths: WorkspacePaths, id: string): RunRecord | undefined {
  const file = recordFile(paths, id);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as RunRecord;
  } catch {
    return undefined;
  }
}

/** Every saved run, newest first. */
export function listRuns(paths: WorkspacePaths): RunRecord[] {
  const folder = runsFolder(paths);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((id) => loadRun(paths, id))
    .filter((run): run is RunRecord => run !== undefined)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id));
}

export function latestRun(paths: WorkspacePaths): RunRecord | undefined {
  return listRuns(paths)[0];
}
