import type { Translate } from '../app/i18n';
import type { Account, AccountType, Option } from './mockData';

export interface TextOption {
  value: string;
  label: string;
}

/** Accounts as dropdown options: "Everyday Account (123-456-001)". The value is the account id. */
export function accountOptions(list: Account[], types: AccountType[] = ['deposit']): TextOption[] {
  return list.filter((account) => types.includes(account.type)).map((account) => ({ value: account.id, label: accountLabel(account) }));
}

export function accountLabel(account: Account): string {
  return `${account.name} (${account.number})`;
}

/** Options whose labels are translation keys, turned into options with translated text. */
export function translateOptions(options: Option[], t: Translate): TextOption[] {
  return options.map((option) => ({ value: option.value, label: t(option.label) }));
}

export function optionLabel(options: TextOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? '';
}
