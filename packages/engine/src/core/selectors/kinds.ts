// The words a target may use. Source of truth for docs/YAML_COMMANDS.md, section 6,
// and for the script that runs inside the page (core/inpage).

/** Words usable before `[n]`: `button[2]`, `textbox[1]`, `card[last]`. */
export const kindWords = [
  'button',
  'icon button',
  'link',
  'card',
  'tab',
  'chip',
  'textbox',
  'password',
  'select',
  'autocomplete',
  'date',
  'checkbox',
  'switch',
  'radio',
  'otp',
  'upload',
  'accordion',
  'menu item',
  'row',
] as const;

export type Kind = (typeof kindWords)[number];

/** Words usable as a container, before ` > `. `row[n]` is also a container and is listed with the kinds. */
export const containerWords = ['main', 'form', 'dialog', 'menu', 'table', 'header', 'nav'] as const;

export type Container = (typeof containerWords)[number];

export function isKind(word: string): word is Kind {
  return (kindWords as readonly string[]).includes(word);
}

export function isContainer(word: string): word is Container {
  return (containerWords as readonly string[]).includes(word);
}

/** Kinds that take typed text. */
export const typingKinds: readonly Kind[] = ['textbox', 'password', 'otp', 'autocomplete', 'date'];

/** Kinds that are switched on and off. */
export const checkKinds: readonly Kind[] = ['checkbox', 'switch', 'radio'];

/** Kinds that offer a list of options to pick from. */
export const choiceKinds: readonly Kind[] = ['select', 'autocomplete', 'radio'];
