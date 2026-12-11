import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { workspacePaths, type WorkspacePaths } from '../src/core/config/workspace.js';
import { collectJourneys, journeyRef, listYamlFiles } from '../src/core/yaml/files.js';
import { retarget } from '../src/core/yaml/retarget.js';

let root = '';
let paths: WorkspacePaths;

function write(relative: string, text: string): string {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  return file;
}

const journey = (title: string, target: string): string => `journey: ${title}
use: common/login

steps:
  # the button at the bottom of the form
  - click: Next   # keep this comment
    target:
      - ${target}
      - form > button[last]
  - snapshot: Review
    ignore: ${target}
`;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'autoexplore-files-'));
  paths = workspacePaths(root);
  write('journeys/common/login.yaml', 'flow: Log in\nsteps:\n  - open: /auth/\n  - click: Log in\n    target: id=loginButton\n');
  write('journeys/generated/pay/paynow.yaml', journey('PayNow (generated)', 'text=Next'));
  write('journeys/generated/pay/transfer.yaml', journey('Transfer', 'text=Next'));
  write('journeys/generated/_retired/old.yaml', journey('Old', 'text=Next'));
  write('journeys/manual/pay/paynow.yaml', journey('PayNow (edited by hand)', 'text=Next'));
  write('journeys/manual/extra/by-hand.yaml', journey('By hand', 'testid=other'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('finding journeys', () => {
  it('skips retired journeys and hidden files', () => {
    write('journeys/generated/.hidden.yaml', 'x: 1\n');
    expect(listYamlFiles(paths.generated).map((file) => path.relative(paths.generated, file))).toEqual([path.join('pay', 'paynow.yaml'), path.join('pay', 'transfer.yaml')]);
    expect(listYamlFiles(path.join(root, 'nowhere'))).toEqual([]);
  });

  it('runs the manual file in place of the generated file with the same path', () => {
    const { journeys } = collectJourneys(paths, []);
    expect(journeys.map((ref) => [ref.id, ref.origin])).toEqual([
      ['extra/by-hand', 'manual'],
      ['pay/paynow', 'manual'],
      ['pay/transfer', 'generated'],
    ]);
    const paynow = journeys.find((ref) => ref.id === 'pay/paynow');
    expect(paynow?.file).toBe(path.join(paths.manual, 'pay', 'paynow.yaml'));
    expect(paynow?.replaces).toBe(path.join(paths.generated, 'pay', 'paynow.yaml'));
  });

  it('swaps in the manual twin even when the generated file is named', () => {
    const ref = journeyRef(paths, path.join(paths.generated, 'pay', 'paynow.yaml'));
    expect(ref).toMatchObject({ id: 'pay/paynow', origin: 'manual', file: path.join(paths.manual, 'pay', 'paynow.yaml') });
    const { journeys } = collectJourneys(paths, [path.join(paths.generated, 'pay')]);
    expect(journeys.map((entry) => entry.origin)).toEqual(['manual', 'generated']);
  });

  it('B-49 leaves files under generated/_errors/ out, unless that folder is named', () => {
    write('journeys/generated/_errors/pay/broken.yaml', journey('Broken', 'text=Next'));
    expect(collectJourneys(paths, []).journeys.map((ref) => ref.id)).not.toContain('_errors/pay/broken');
    expect(collectJourneys(paths, [paths.generated]).journeys.map((ref) => ref.id)).toEqual(['pay/paynow', 'pay/transfer']);
    const named = collectJourneys(paths, [path.join(paths.generated, '_errors')]).journeys;
    expect(named.map((ref) => ref.id)).toEqual(['_errors/pay/broken']);
  });

  it('leaves shared flows out of a folder and reports paths that do not exist', () => {
    const { journeys, missing } = collectJourneys(paths, [paths.journeys, path.join(root, 'journeys', 'gone.yaml')]);
    expect(journeys.map((ref) => ref.id)).toEqual(['extra/by-hand', 'pay/paynow', 'pay/transfer']);
    expect(missing).toEqual([path.join(root, 'journeys', 'gone.yaml')]);
  });
});

describe('retarget', () => {
  const generated = (): string => readFileSync(path.join(paths.generated, 'pay', 'transfer.yaml'), 'utf8');
  const manual = (): string => readFileSync(path.join(paths.manual, 'pay', 'paynow.yaml'), 'utf8');

  it('changes nothing with a dry run, and says what it would change', () => {
    const before = generated();
    const result = retarget(paths, { from: 'text=Next', to: 'testid=next-button', dryRun: true, includeManual: false });
    expect(generated()).toBe(before);
    expect(result.steps).toBe(4);
    expect(result.changed.map((hit) => [path.relative(root, hit.file), hit.lines])).toEqual([
      [path.join('journeys', 'generated', 'pay', 'paynow.yaml'), [8, 11]],
      [path.join('journeys', 'generated', 'pay', 'transfer.yaml'), [8, 11]],
    ]);
  });

  it('rewrites generated files, keeps comments and spacing, and leaves manual files alone', () => {
    const manualBefore = manual();
    const result = retarget(paths, { from: ' text=Next ', to: 'testid=next-button', dryRun: false, includeManual: false });
    expect(generated()).toBe(journey('Transfer', 'testid=next-button'));
    expect(manual()).toBe(manualBefore);
    expect(result.leftAlone.map((hit) => path.relative(root, hit.file))).toEqual([path.join('journeys', 'manual', 'pay', 'paynow.yaml')]);
    expect(result.unreadable).toEqual([]);
  });

  it('rewrites manual files only when asked to', () => {
    const result = retarget(paths, { from: 'text=Next', to: 'testid=next-button', dryRun: false, includeManual: true });
    expect(manual()).toBe(journey('PayNow (edited by hand)', 'testid=next-button'));
    expect(result.leftAlone).toEqual([]);
    expect(result.steps).toBe(6);
  });

  it('can be limited to one folder, and does not touch the retired journeys', () => {
    const retired = readFileSync(path.join(paths.generated, '_retired', 'old.yaml'), 'utf8');
    const result = retarget(paths, { from: 'testid=other', to: 'testid=new', folder: path.join(paths.manual, 'extra'), dryRun: false, includeManual: true });
    expect(result.changed).toHaveLength(1);
    expect(readFileSync(path.join(paths.manual, 'extra', 'by-hand.yaml'), 'utf8')).toBe(journey('By hand', 'testid=new'));
    expect(readFileSync(path.join(paths.generated, '_retired', 'old.yaml'), 'utf8')).toBe(retired);
  });

  it('quotes a new target that YAML would misread, and keeps Windows line endings', () => {
    write('journeys/generated/pay/windows.yaml', journey('Windows', 'testid=old').replace(/\n/g, '\r\n'));
    retarget(paths, { from: 'testid=old', to: 'text=Total: 5', dryRun: false, includeManual: false });
    const text = readFileSync(path.join(paths.generated, 'pay', 'windows.yaml'), 'utf8');
    expect(text).toContain('      - "text=Total: 5"\r\n');
    expect(text).toContain('    ignore: "text=Total: 5"\r\n');
    expect(text.split('\r\n').length).toBe(journey('Windows', 'x').split('\n').length);
  });

  it('refuses a target it cannot read', () => {
    expect(() => retarget(paths, { from: 'buton[1]', to: 'testid=x', dryRun: true, includeManual: false })).toThrow('--from "buton[1]"');
    expect(() => retarget(paths, { from: 'text=Next', to: '', dryRun: true, includeManual: false })).toThrow('--to ""');
  });
});
