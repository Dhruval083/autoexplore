import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { commandList, generatedSections, updateReference } from '../src/core/commands/reference.js';
import { commandNames, commands, findCommand, linesFor, stepLines } from '../src/core/commands/registry.js';
import { parseJourneyText } from '../src/core/yaml/parse.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const page = readFileSync(path.join(repo, 'docs', 'YAML_COMMANDS.md'), 'utf8');

describe('the command registry', () => {
  it('holds every command once', () => {
    expect(commandNames).toHaveLength(28);
    expect(new Set(commandNames).size).toBe(commandNames.length);
    expect(findCommand('Pick  Date')?.name).toBe('pick date');
    expect(findCommand('tap')).toBeUndefined();
  });

  it('documents every command with an example that the parser accepts once it has a target', () => {
    for (const command of commands) {
      expect(command.docs.length, `"${command.name}" has no row in the help page`).toBeGreaterThan(0);
      for (const row of command.docs) {
        // The examples in the help page leave the "target:" line out. Add one where it is needed.
        const lines = row.example.map((line) => `  ${line}`);
        if (command.target === 'needed') lines.push('    target: testid=example');
        const steps = lines.join('\n');
        const { problems } = parseJourneyText(`journey: Example\nuse: common/login\nsteps:\n${steps}\n`, 'example.yaml');
        expect(problems.filter((problem) => problem.severity === 'error').map((problem) => problem.message), `example of "${command.name}"`).toEqual([]);
      }
    }
  });

  it('offers the shared step lines to every command', () => {
    const lines = linesFor(findCommand('fill')!);
    for (const line of stepLines) expect(lines).toContain(line.name);
    expect(lines).toContain('with');
    expect(lines).toContain('target');
  });
});

describe('docs/YAML_COMMANDS.md', () => {
  it('has a marked place for every generated part', () => {
    expect(updateReference(page).missing).toEqual([]);
    expect(Object.keys(generatedSections()).sort()).toEqual(
      ['capturing', 'checking-things', 'doing-things', 'moving-around', 'no-target', 'step-lines', 'target-words', 'waiting'].sort(),
    );
  });

  it('matches the code: "autoexplore commands --write" would change nothing', () => {
    expect(updateReference(page).text).toBe(page);
  });

  it('mentions every command', () => {
    for (const name of commandNames) expect(page, `"${name}" is missing from the help page`).toContain(`\`${name}`);
    expect(commandList()).toContain('pick date');
  });

  it('reports a page that lost its markers instead of guessing', () => {
    const { text, missing } = updateReference('# A page with no markers\n');
    expect(text).toBe('# A page with no markers\n');
    expect(missing).toContain('doing-things');
  });
});
