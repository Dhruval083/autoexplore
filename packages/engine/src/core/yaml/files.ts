// Finding journey files on disk, and the rule that a file in journeys/manual/ replaces the
// file with the same path in journeys/generated/ (docs/YAML_COMMANDS.md, section 10).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { WorkspacePaths } from '../config/workspace.js';
import { parseJourneyText, type ParsedFile } from './parse.js';

/**
 * Folders whose files are never run unless named: journeys the last crawl could no longer
 * reach, journeys whose replay failed, and journeys that reach an error screen (B-49).
 */
const SKIPPED_FOLDERS = new Set(['_retired', '_unverified', '_errors', 'node_modules']);

export function isYamlFile(file: string): boolean {
  return /\.ya?ml$/i.test(file);
}

/** Every YAML file under a folder, in a stable order. */
export function listYamlFiles(folder: string): string[] {
  if (!existsSync(folder)) return [];
  const files: string[] = [];
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) visit(full);
      } else if (isYamlFile(entry.name)) files.push(full);
    }
  };
  visit(folder);
  return files;
}

export function readJourneyFile(file: string): ParsedFile {
  return parseJourneyText(readFileSync(file, 'utf8'), file);
}

function inside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export interface JourneyRef {
  /** A short name that stays the same for a manual file and the generated file it replaces: `pay/paynow-mobile`. */
  id: string;
  /** Absolute path of the file that is run. */
  file: string;
  origin: 'manual' | 'generated' | 'other';
  /** The generated file this manual file is run in place of. */
  replaces?: string;
}

function withoutExtension(file: string): string {
  return file.replace(/\.ya?ml$/i, '').split(path.sep).join('/');
}

/** Describes one file, swapping a generated file for its manual twin when there is one. */
export function journeyRef(paths: WorkspacePaths, file: string): JourneyRef {
  const absolute = path.resolve(file);
  if (inside(paths.manual, absolute)) {
    const relative = path.relative(paths.manual, absolute);
    const twin = path.join(paths.generated, relative);
    return { id: withoutExtension(relative), file: absolute, origin: 'manual', ...(existsSync(twin) ? { replaces: twin } : {}) };
  }
  if (inside(paths.generated, absolute)) {
    const relative = path.relative(paths.generated, absolute);
    const twin = path.join(paths.manual, relative);
    if (existsSync(twin)) return { id: withoutExtension(relative), file: twin, origin: 'manual', replaces: absolute };
    return { id: withoutExtension(relative), file: absolute, origin: 'generated' };
  }
  return { id: withoutExtension(path.relative(paths.root, absolute)), file: absolute, origin: 'other' };
}

/**
 * The journeys behind a list of files and folders, or behind "everything" when the list is
 * empty. Shared flows are left out. Each journey appears once, in a stable order.
 */
export function collectJourneys(paths: WorkspacePaths, selection: readonly string[]): { journeys: JourneyRef[]; missing: string[] } {
  const files: string[] = [];
  const missing: string[] = [];
  if (selection.length === 0) {
    files.push(...listYamlFiles(paths.generated), ...listYamlFiles(paths.manual));
  }
  for (const entry of selection) {
    const absolute = path.resolve(entry);
    if (!existsSync(absolute)) missing.push(entry);
    else if (statSync(absolute).isDirectory()) files.push(...listYamlFiles(absolute).filter((file) => !inside(paths.common, file)));
    else files.push(absolute);
  }
  const byId = new Map<string, JourneyRef>();
  for (const file of files) {
    const ref = journeyRef(paths, file);
    const known = byId.get(ref.id);
    if (!known) byId.set(ref.id, ref);
    else if (!known.replaces && ref.replaces) byId.set(ref.id, ref);
  }
  const journeys = Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
  return { journeys, missing };
}

/**
 * Every journey of the workspace that a run of everything would run, with its title: a
 * manual file in place of its generated twin, no shared flows, no guides (B-58).
 */
export function journeyTitles(paths: WorkspacePaths): Array<{ id: string; file: string; title: string; runWith?: string[] }> {
  return collectJourneys(paths, []).journeys.flatMap((ref) => {
    const journey = readJourneyFile(ref.file).journey;
    return journey && journey.kind === 'journey' ? [{ id: ref.id, file: ref.file, title: journey.title, ...(journey.runWith ? { runWith: journey.runWith } : {}) }] : [];
  });
}

export interface NamedFile {
  /** Absolute path of the file. */
  file: string;
  /** Its name as `use:` and the runner take it: the path under `journeys/`, without `.yaml`. */
  flowName: string;
}

/**
 * Finds a journey or a shared flow by the name a person gives it: `common/login`,
 * `pay-and-transfer/paynow/mobile`, the same with `manual/` or `generated/` in front,
 * or a path to the file. A manual journey wins over the generated one of the same name.
 */
export function findByName(paths: WorkspacePaths, name: string): NamedFile | undefined {
  const bare = name.trim().replace(/\.ya?ml$/i, '');
  const candidates = [
    path.join(paths.manual, `${bare}.yaml`),
    path.join(paths.generated, `${bare}.yaml`),
    path.join(paths.journeys, `${bare}.yaml`),
    path.resolve(`${bare}.yaml`),
    path.resolve(paths.root, `${bare}.yaml`),
  ];
  const file = candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
  if (!file) return undefined;
  return { file, flowName: withoutExtension(path.relative(paths.journeys, file)) };
}
