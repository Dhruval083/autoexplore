// Help from a person with a form the rules cannot pass (docs/ARCHITECTURE.md, 7.10 and 7.14).
// The crawl asks through a helper the command line gives it: the helper puts the recorder's
// listener into the page, so the explorer never imports the recorder. What the person did is
// merged with the tool's own steps here, and turned into rules for that screen. Plain logic.
import type { WrittenStep } from '../../core/index.js';

/** What a person did on a form, as the recorder wrote it. */
export interface PersonAnswer {
  steps: WrittenStep[];
  /** Fields where a password was typed that is in no secrets file. */
  missingSecrets: Array<{ name: string; field: string }>;
}

export interface AskRequest {
  /** The screen's name, for the message to the person. */
  screen: string;
  /** Why the tool gave up, in its own words. */
  why: string;
  /** The label of the form's main button. */
  main: string;
  /** Its targets: the form passed only after a click on it, or Enter in a field. */
  mainTargets: string[];
  /** True once the page shows that the form passed. */
  passed: () => Promise<boolean>;
  timeoutMs: number;
}

/** Asks a person to fill a form in the browser window. Null: nobody passed it in time. */
export interface PersonHelper {
  ask(request: AskRequest): Promise<PersonAnswer | null>;
}

/** The commands that give a field its value. */
const FIELD_COMMANDS = new Set(['fill', 'clear', 'select', 'pick date', 'check', 'uncheck', 'upload']);

const sameField = (a: WrittenStep, b: WrittenStep): boolean => (a.targets[0] !== undefined && a.targets[0] === b.targets[0]) || (a.name !== '' && a.name === b.name);

/**
 * The steps of the passed form: the tool's values for the fields the person left alone, then
 * what the person did, the press of the main button included. Screen checks the recorder
 * wrote are left out: the journey writes its own.
 */
export function mergePersonSteps(tool: readonly WrittenStep[], person: readonly WrittenStep[]): WrittenStep[] {
  const done = person.filter((step) => step.command !== 'on screen' && step.command !== 'snapshot');
  const touched = done.filter((step) => FIELD_COMMANDS.has(step.command));
  const kept = tool.filter((step) => FIELD_COMMANDS.has(step.command) && !touched.some((other) => sameField(step, other)));
  return [...kept, ...done];
}

/** The value a step gives its field, as a rule's `use:` writes it. Null for a step that gives none. */
function valueOf(step: WrittenStep): string | null {
  switch (step.command) {
    case 'fill':
      return step.details['with'] ?? null;
    case 'select':
      return step.details['option'] ?? null;
    case 'pick date':
      return step.details['date'] ?? null;
    case 'upload':
      return step.details['file'] ?? null;
    case 'check':
      return 'yes';
    case 'uncheck':
      return 'no';
    default:
      return null;
  }
}

/**
 * The rules a person's answer gives: one per field they gave a value, the last value winning.
 * A password that is in no secrets file is not saved (`${recorded...}`): `skipped` names it.
 */
export function rulesFromAnswer(answer: PersonAnswer): { rules: Array<{ field: string; use: string }>; skipped: string[] } {
  const missing = new Set(answer.missingSecrets.map((secret) => `\${${secret.name}}`));
  const byField = new Map<string, string>();
  const skipped: string[] = [];
  for (const step of answer.steps) {
    const value = valueOf(step);
    if (value === null || step.name === '') continue;
    if (missing.has(value)) {
      if (!skipped.includes(step.name)) skipped.push(step.name);
      byField.delete(step.name);
      continue;
    }
    byField.set(step.name, value);
  }
  return { rules: Array.from(byField, ([field, use]) => ({ field, use })), skipped };
}
