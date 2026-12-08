// Options of a dropdown or radio group grouped by the form each one shows (docs/ARCHITECTURE.md,
// 7.6 and 7.14): options that show the same fields are only values; another set of fields is
// a variant with its own journey. Plain logic, no text.
import type { FormField } from './inpage.js';

/** Positions 1 to `total` to try, at most `limit` of them, spread evenly, the first always included. */
export function spreadPositions(total: number, limit: number): number[] {
  if (total <= 0) return [];
  if (total <= limit) return Array.from({ length: total }, (_unused, index) => index + 1);
  const positions = new Set<number>();
  for (let index = 0; index < limit; index += 1) positions.add(Math.round((index * (total - 1)) / Math.max(1, limit - 1)) + 1);
  return Array.from(positions).sort((a, b) => a - b);
}

/** The key of a field: its kind and the first text-free target, or its kind and label when it has none. */
export function fieldKey(field: Pick<FormField, 'kind' | 'description'>, target: string | undefined): string {
  return `${field.kind}:${target ?? `"${field.description.label}"`}`;
}

/** The shape of a form: the sorted keys of its fields. Values, flags and text are left out. */
export function formShape(keys: readonly string[]): string {
  return Array.from(new Set(keys)).sort().join('\n');
}

export interface ProbedOption {
  position: number;
  shape: string;
  /** What the field showed with this option chosen, for naming a variant. Page text. */
  shown?: string | null;
}

/** Positions grouped by shape, in the order each shape first appeared. */
export function groupByShape(probed: readonly ProbedOption[]): number[][] {
  const groups = new Map<string, number[]>();
  for (const option of probed) {
    const group = groups.get(option.shape);
    if (group) group.push(option.position);
    else groups.set(option.shape, [option.position]);
  }
  return Array.from(groups.values());
}

/** What the explorer decided about one dropdown or radio group, for the coverage report. */
export interface ChoiceDecision {
  /** The field's label, for people. */
  label: string;
  kind: string;
  /** How many options the list has. */
  options: number;
  /** 'shapes': probed; 'every option': listed under `try every option`; 'data list': one seeded pick. */
  treatment: 'shapes' | 'every option' | 'data list';
  /** Groups of positions that show the same fields. One group: the options are only values. */
  groups: number[][];
  /** The positions that became variants, the main one first. */
  variants: number[];
  /** What the field showed for each probed position, for naming variants. Page text, kept in the crawl state only. */
  names?: Record<string, string>;
}

/** The variants a decision gives: the first position of each group, or every probed option for `try every option`. */
export function variantsOf(treatment: ChoiceDecision['treatment'], groups: readonly number[][]): number[] {
  if (treatment === 'data list') return [];
  if (treatment === 'every option') return groups.flat().sort((a, b) => a - b);
  return groups.map((group) => group[0] as number);
}
