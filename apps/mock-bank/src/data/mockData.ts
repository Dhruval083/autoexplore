import type { StringKey } from '../i18n/strings';

/** All data of the sample bank. Invented for this project; none of it is real. */

export type AccountType = 'deposit' | 'card' | 'loan' | 'investment';

export interface Account {
  id: string;
  name: string;
  number: string;
  type: AccountType;
  balance: number;
}

export interface Payee {
  id: string;
  name: string;
  bank: string;
  account: string;
}

export interface Option {
  value: string;
  label: StringKey;
}

export const accounts: Account[] = [
  { id: 'acc-1', name: 'Everyday Account', number: '123-456-001', type: 'deposit', balance: 12500.5 },
  { id: 'acc-2', name: 'Savings Plus', number: '123-456-002', type: 'deposit', balance: 48210 },
  { id: 'card-1', name: 'Platinum Card', number: '5520-88XX-XXXX-1234', type: 'card', balance: -820.1 },
  { id: 'loan-1', name: 'Home Loan', number: '880-001-55', type: 'loan', balance: -412000 },
  { id: 'inv-1', name: 'SRS Account', number: '990-771-20', type: 'investment', balance: 15300 },
];

export const initialPayees: Payee[] = [
  { id: 'payee-1', name: 'Mei Ling Wong', bank: 'Harbour Bank', account: '0012345678' },
  { id: 'payee-2', name: 'Rahul Menon', bank: 'Lion City Bank', account: '4455667788' },
  { id: 'payee-3', name: 'Siti Rahman', bank: 'Orchid Savings Bank', account: '9081726354' },
  { id: 'payee-4', name: 'Daniel Koh', bank: 'Straits Bank', account: '7001200340' },
  { id: 'payee-5', name: 'Green Leaf Florist', bank: 'Merlion Trust', account: '3300112299' },
];

export const banks: string[] = [
  'Demo Bank',
  'Harbour Bank',
  'Lion City Bank',
  'Merlion Trust',
  'Orchid Savings Bank',
  'Raffles Commercial Bank',
  'Straits Bank',
  'Temasek Credit Union',
];

export const countries: Option[] = [
  { value: 'SG', label: 'country.sg' },
  { value: 'MY', label: 'country.my' },
  { value: 'CN', label: 'country.cn' },
  { value: 'IN', label: 'country.in' },
  { value: 'GB', label: 'country.gb' },
  { value: 'US', label: 'country.us' },
];

export const purposes: Option[] = [
  { value: 'FAM', label: 'purpose.family' },
  { value: 'RENT', label: 'purpose.rent' },
  { value: 'EDU', label: 'purpose.education' },
  { value: 'INV', label: 'purpose.investment' },
  { value: 'GIFT', label: 'purpose.gift' },
  { value: 'OTH', label: 'purpose.other' },
];

export const billers: Option[] = [
  { value: 'PWR', label: 'biller.power' },
  { value: 'WTR', label: 'biller.water' },
  { value: 'NET', label: 'biller.broadband' },
  { value: 'TWN', label: 'biller.townCouncil' },
  { value: 'INS', label: 'biller.insurance' },
];

/**
 * The groups the Pay bills picker shows the billers in, the first one open at first
 * (DECISIONS B-56). Every biller sits in exactly one group, in the order of `billers`.
 */
export const billerGroups: Array<{ id: string; label: StringKey; values: string[] }> = [
  { id: 'utilities', label: 'bills.group.utilities', values: ['PWR', 'WTR', 'TWN'] },
  { id: 'internet', label: 'bills.group.internet', values: ['NET'] },
  { id: 'insurance', label: 'bills.group.insurance', values: ['INS'] },
];

export const employmentTypes: Option[] = [
  { value: 'EMP', label: 'employment.employed' },
  { value: 'SELF', label: 'employment.self' },
  { value: 'STU', label: 'employment.student' },
  { value: 'RET', label: 'employment.retired' },
];

export const cardTypes: Option[] = [
  { value: 'CLASSIC', label: 'card.classic' },
  { value: 'GOLD', label: 'card.gold' },
  { value: 'PLATINUM', label: 'card.platinum' },
];

export const documentTypes: Option[] = [
  { value: 'INCOME', label: 'doc.income' },
  { value: 'ADDRESS', label: 'doc.address' },
  { value: 'IDENTITY', label: 'doc.identity' },
];

export const notifyChannels: Option[] = [
  { value: 'SMS', label: 'notify.sms' },
  { value: 'EMAIL', label: 'notify.email' },
  { value: 'PUSH', label: 'notify.push' },
];

export const notifyThresholds = ['100', '500', '1000'];

export const initialProfile = {
  mobile: '+6581234567',
  email: 'alex.tan@example.com',
  address: '12 Sample Street, #03-04, Singapore 123456',
};

export type ProfileField = keyof typeof initialProfile;
