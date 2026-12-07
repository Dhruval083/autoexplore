// Builds the command reference from the registry, for `autoexplore commands`.
// `--write` puts the tables into docs/YAML_COMMANDS.md, between marker comments, so the help
// page can never say something the runner does not do.
import { containerWords, kindWords } from '../selectors/kinds.js';
import { commands, IGNORE_LINE, stepLines } from './registry.js';
import { groups, type CommandDef, type DocRow, type Group } from './types.js';

const LAST_COLUMN: Record<Group, string> = {
  'Moving around': 'What it does',
  'Doing things': 'What it does',
  'Checking things': 'Passes when',
  Capturing: 'What it does',
  Waiting: 'What it does',
};

/** Groups whose commands have no detail lines, so the column is left out. */
const NO_DETAIL_COLUMN: ReadonlySet<Group> = new Set(['Waiting']);

function shown(command: CommandDef, row: DocRow): string {
  return row.shownAs ?? `\`${command.name}:\``;
}

function detailCell(command: CommandDef, row: DocRow): string {
  const lines = Object.keys(command.details).map((name) => `\`${name}:\``);
  if (command.target === 'route or target' || command.target === 'optional') lines.push('`target:`');
  if (command.name === 'snapshot' && row.shownAs === '`snapshot:`') lines.push(`\`${IGNORE_LINE}:\``);
  return lines.join(', ');
}

function exampleCell(row: DocRow): string {
  return row.example.map((line) => `\`${line}\``).join('<br>');
}

function rowsOf(group: Group): Array<{ command: CommandDef; row: DocRow }> {
  return commands.flatMap((command) => command.docs.filter((row) => row.group === group).map((row) => ({ command, row })));
}

export function groupTable(group: Group): string {
  const withDetails = !NO_DETAIL_COLUMN.has(group);
  const head = withDetails
    ? `| Command | Detail lines | Example | ${LAST_COLUMN[group]} |\n|---|---|---|---|`
    : `| Command | Example | ${LAST_COLUMN[group]} |\n|---|---|---|`;
  const body = rowsOf(group).map(({ command, row }) =>
    withDetails
      ? `| ${shown(command, row)} | ${detailCell(command, row)} | ${exampleCell(row)} | ${row.text} |`
      : `| ${shown(command, row)} | ${exampleCell(row)} | ${row.text} |`,
  );
  return [head, ...body].join('\n');
}

export function stepLinesTable(): string {
  const body = stepLines.map((line) => `| \`${line.name}:\` | \`${line.example}\` | ${line.text} |`);
  return ['| Line | Example | Meaning |', '|---|---|---|', ...body].join('\n');
}

export function noTargetSentence(): string {
  const names = commands.filter((command) => command.target === 'none' || command.target === 'optional').map((command) => `\`${command.name}\``);
  return `Steps that need no \`target:\`: ${names.join(', ')}, and \`on screen\` when it has a \`route:\`.`;
}

export function kindWordsSentence(): string {
  const kinds = kindWords.map((word) => `\`${word}\``).join(', ');
  const containers = containerWords.map((word) => `\`${word}\``);
  containers.splice(containers.indexOf('`table`') + 1, 0, '`row[n]`');
  return `Words usable before \`[n]\`: ${kinds}.\nWords usable as a container: ${containers.join(', ')}.`;
}

function sectionId(group: Group): string {
  return group.toLowerCase().replace(/\s+/g, '-');
}

/** Every generated part of the help page, by the name used in its marker comments. */
export function generatedSections(): Record<string, string> {
  const sections: Record<string, string> = {};
  for (const group of groups) sections[sectionId(group)] = groupTable(group);
  sections['step-lines'] = stepLinesTable();
  sections['no-target'] = noTargetSentence();
  sections['target-words'] = kindWordsSentence();
  return sections;
}

const startMarker = (id: string): string => `<!-- generated:${id} start: written by "autoexplore commands --write", do not edit by hand -->`;
const endMarker = (id: string): string => `<!-- generated:${id} end -->`;

/**
 * Replaces the generated parts of the help page. Text outside the markers is kept as it is.
 * Returns the new text and the names of markers that were not found in the page.
 */
export function updateReference(markdown: string): { text: string; missing: string[] } {
  let text = markdown;
  const missing: string[] = [];
  for (const [id, content] of Object.entries(generatedSections())) {
    const start = text.indexOf(`<!-- generated:${id} start`);
    const end = text.indexOf(endMarker(id));
    if (start < 0 || end < 0 || end < start) {
      missing.push(id);
      continue;
    }
    text = `${text.slice(0, start)}${startMarker(id)}\n${content}\n${text.slice(end)}`;
  }
  return { text, missing };
}

/** The list printed by `autoexplore commands`: every command with an example. */
export function commandList(): string {
  const lines: string[] = [];
  for (const group of groups) {
    lines.push('', group.toUpperCase());
    for (const { command, row } of rowsOf(group)) {
      const details = detailCell(command, row).replace(/`/g, '');
      lines.push(`  ${shown(command, row).replace(/`/g, '').padEnd(18)} ${row.text.replace(/`/g, '')}`);
      for (const example of row.example) lines.push(`${' '.repeat(23)}${example}`);
      if (details) lines.push(`${' '.repeat(23)}(lines it can have: ${details})`);
    }
  }
  lines.push('', 'LINES ANY STEP CAN HAVE');
  for (const line of stepLines) lines.push(`  ${`${line.name}:`.padEnd(18)} ${line.text.replace(/`/g, '')}`, `${' '.repeat(23)}${line.example}`);
  lines.push('', kindWordsSentence().replace(/`/g, ''), '', 'The full guide is docs/YAML_COMMANDS.md.');
  return lines.join('\n').trimStart();
}
