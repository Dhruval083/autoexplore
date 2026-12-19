import type { FieldRuleName } from '../data/fieldRules';
import type { StringKey } from '../i18n/strings';
import type { Area } from './screens';

/**
 * The journeys and rules the sample bank contains, as plain data. Together with
 * app/screens.ts this is the answer key the explorer is measured against: GROUND_TRUTH.md is
 * generated from these two files (scripts/build-ground-truth.ts), and test/flows.test.ts
 * checks every entry here against the real screens and the real rule functions.
 *
 * Keep this file in step with the pages. When a page gains a flow, a variant or a rule, add
 * it here and run `npm run ground-truth`.
 */

export interface FlowDef {
  id: string;
  /** How a person would name the journey. */
  name: string;
  area: Area;
  /** Screen ids from app/screens.ts, in the order a person passes them after login. */
  path: string[];
  /** Variants that show different fields or steps. Each one is a journey of its own. */
  variants?: string[];
  /** True when the flow asks for a one-time password. */
  otp: boolean;
  notes?: string;
}

export const flows: FlowDef[] = [
  {
    id: 'paynow',
    name: 'Transfer via PayNow',
    area: 'pay',
    path: ['dashboard', 'payHub', 'payNow', 'review-paynow', 'otpDialog', 'result-paynow'],
    variants: ['Mobile', 'NRIC/FIN', 'UEN (one more optional field)', 'VPA'],
    otp: true,
    notes: 'Each tab shows a different first field.',
  },
  {
    id: 'transfer-own',
    name: 'Transfer to my accounts',
    area: 'pay',
    path: ['dashboard', 'payHub', 'transferOwn', 'review-own', 'result-own'],
    otp: false,
    notes: 'Also starts from Transfer on a deposit account card. Uses the date picker. No one-time password.',
  },
  {
    id: 'transfer-other',
    name: 'Transfer to other account',
    area: 'pay',
    path: ['dashboard', 'payHub', 'transferOther', 'review-other', 'otpDialog', 'result-other'],
    variants: ['Purpose from the list', 'Purpose "Other" (one more required field)'],
    otp: true,
    notes: 'Uses the autocomplete for the bank.',
  },
  {
    id: 'transfer-overseas',
    name: 'Overseas transfer',
    area: 'pay',
    path: ['dashboard', 'payHub', 'transferOverseas', 'review-overseas', 'otpDialog', 'result-overseas'],
    variants: ['Bank country other than China', 'Bank country China (payee city required)'],
    otp: true,
    notes: 'Bank country is a stock Material UI Select; the other dropdowns are the sample bank\'s own.',
  },
  {
    id: 'pay-bills',
    name: 'Pay a bill',
    area: 'pay',
    path: ['dashboard', 'payHub', 'payBills', 'review-bills', 'otpDialog', 'result-bills'],
    otp: true,
    notes:
      'Through the Pay bills tab on Pay & transfer. Also starts from Pay bills on a deposit account card. The Biller field opens a dialog to pick from, with a search box and groups (B-56).',
  },
  {
    id: 'payee-add',
    name: 'Save a new payee',
    area: 'pay',
    path: ['dashboard', 'payHub', 'payeeAdd', 'payHub'],
    otp: false,
    notes: 'The new payee appears in the table, with a success message. It is gone after the next login.',
  },
  {
    id: 'payee-edit',
    name: 'Edit a saved payee',
    area: 'pay',
    path: ['dashboard', 'payHub', 'payeeMenu', 'payeeEditDialog', 'payHub'],
    otp: false,
  },
  {
    id: 'payee-delete',
    name: 'Delete a saved payee',
    area: 'pay',
    path: ['dashboard', 'payHub', 'payeeMenu', 'payeeDeleteDialog', 'payHub'],
    otp: false,
    notes: 'A soft delete: the payee is back after the next login.',
  },
  {
    id: 'srs-contribute',
    name: 'Contribute to SRS',
    area: 'wealth',
    path: ['dashboard', 'wealthHome', 'srsInfo', 'srsForm', 'srsReview', 'srsAck'],
    otp: false,
    notes: 'Wealth is the slow area: about 2.5 seconds on its first visit, with its own loader.',
  },
  {
    id: 'bonds-documents',
    name: 'Open the savings bond documents',
    area: 'wealth',
    path: ['dashboard', 'wealthHome', 'bondDocuments', 'bondReady'],
    otp: false,
    notes:
      'Each of the three document titles is a link with no address and no test id. Its click opens a PDF in a new tab and marks it Read. Continue turns on once all three are read (B-61).',
  },
  {
    id: 'bond-portfolio-subscribe',
    name: 'Subscribe to a bond from the Subscribe tab',
    area: 'wealth',
    path: ['dashboard', 'wealthHome', 'bondPortfolio', 'bondSubscribed'],
    otp: false,
    notes:
      "The page's title and its Portfolio, Subscribe and Redeem tabs sit above the page's own `<main>`; only the chosen tab's bonds are inside it, like the real app (B-63). The tabs have no test id. Subscribe is on the Subscribe tab only; View transactions on the Portfolio tab leads to Bond transactions.",
  },
  {
    id: 'notifications-save',
    name: 'Manage notifications',
    area: 'services',
    path: ['dashboard', 'servicesHome', 'notifications'],
    variants: ['Bill payments', 'Fund transfers', 'Card transactions'],
    otp: false,
    notes: 'Each section is an accordion that is closed at first. A success message appears after Save.',
  },
  {
    id: 'change-password',
    name: 'Change password',
    area: 'services',
    path: ['dashboard', 'servicesHome', 'changePassword'],
    otp: false,
    notes: 'A success message appears after Save. The demo password itself never changes.',
  },
  {
    id: 'document-upload',
    name: 'Upload a document',
    area: 'services',
    path: ['dashboard', 'servicesHome', 'documentUpload'],
    otp: false,
    notes: 'The file input is hidden inside the "Choose file" button. A success message with a reference number appears.',
  },
  {
    id: 'card-apply',
    name: 'Apply for a card',
    area: 'services',
    path: ['dashboard', 'servicesHome', 'cardApply', 'cardApplyResult'],
    variants: ['Classic Card', 'Gold Card', 'Platinum Card'],
    otp: false,
    notes: 'Three steps on one address. The last step has the terms checkbox.',
  },
  {
    id: 'details-edit',
    name: 'Edit your details',
    area: 'profile',
    path: ['dashboard', 'yourDetails', 'detailsEditDialog', 'yourDetails'],
    variants: ['Mobile number', 'Email address', 'Mailing address'],
    otp: false,
    notes: 'Opened with a pencil button that has no text, no label and no test id.',
  },
  {
    id: 'promo-redeem',
    name: 'Redeem a promo code',
    area: 'services',
    path: ['dashboard', 'servicesHome', 'promoRedeem'],
    otp: false,
    notes: 'Takes only the code DEMO-2026 and gives no hint about it: no rule can pass it, so a person must (the stuck queue).',
  },
];

export interface NegativeCase {
  /** English label of the field. */
  field: string;
  /** Screen ids on which a field with this rule exists. */
  screens: string[];
  /** Name of the rule in data/fieldRules.ts. */
  rule: FieldRuleName;
  /** A value the rule accepts. */
  good: string;
  /** Values the rule rejects, each with the message it must show. */
  bad: Array<{ value: string; expect: StringKey }>;
}

/** Rules of single fields. A negative journey types a bad value and expects the message. */
export const negativeCases: NegativeCase[] = [
  {
    field: 'Mobile number',
    screens: ['payNow', 'detailsEditDialog'],
    rule: 'mobile',
    good: '+6581234567',
    bad: [
      { value: '', expect: 'err.required' },
      { value: '81234567', expect: 'err.mobile' },
      { value: '+6512345678', expect: 'err.mobile' },
    ],
  },
  {
    field: 'NRIC/FIN',
    screens: ['payNow'],
    rule: 'nric',
    good: 'S1234567A',
    bad: [
      { value: 'S123', expect: 'err.nric' },
      { value: 's1234567a', expect: 'err.nric' },
    ],
  },
  {
    field: 'Unique Entity Number (UEN)',
    screens: ['payNow'],
    rule: 'uen',
    good: '201912345K',
    bad: [{ value: '2019K', expect: 'err.uen' }],
  },
  {
    field: 'Virtual payment address (VPA)',
    screens: ['payNow'],
    rule: 'vpa',
    good: 'alex@demobank',
    bad: [{ value: 'alex', expect: 'err.vpa' }],
  },
  {
    field: 'Amount (SGD)',
    screens: ['payNow', 'transferOwn', 'transferOther', 'transferOverseas', 'payBills'],
    rule: 'amount',
    good: '25.50',
    bad: [
      { value: '', expect: 'err.required' },
      { value: 'abc', expect: 'err.amountFormat' },
      { value: '10.999', expect: 'err.amountFormat' },
      { value: '0', expect: 'err.amountPositive' },
      { value: '5000.01', expect: 'err.amountLimit' },
    ],
  },
  {
    field: 'Amount (SGD), SRS',
    screens: ['srsForm'],
    rule: 'srsAmount',
    good: '1000',
    bad: [
      { value: '0', expect: 'err.amountPositive' },
      { value: '15300.01', expect: 'err.srsCap' },
    ],
  },
  {
    field: 'Account number',
    screens: ['transferOther', 'transferOverseas', 'payeeAdd'],
    rule: 'accountNumber',
    good: '0012345678',
    bad: [
      { value: '12345', expect: 'err.accountNumber' },
      { value: '12345abc', expect: 'err.accountNumber' },
    ],
  },
  {
    field: 'SWIFT code',
    screens: ['transferOverseas'],
    rule: 'swift',
    good: 'DEMOSGSG',
    bad: [
      { value: 'DEMO', expect: 'err.swift' },
      { value: 'DEMOSGSG1', expect: 'err.swift' },
    ],
  },
  {
    field: 'Bill reference number',
    screens: ['payBills'],
    rule: 'billReference',
    good: '12345678',
    bad: [{ value: '1234', expect: 'err.billReference' }],
  },
  {
    field: 'New password',
    screens: ['changePassword'],
    rule: 'newPassword',
    good: 'Fresh#2026',
    bad: [
      { value: 'short1', expect: 'err.passwordFormat' },
      { value: 'onlyletters', expect: 'err.passwordFormat' },
      { value: '12345678', expect: 'err.passwordFormat' },
    ],
  },
  {
    field: 'Email address',
    screens: ['detailsEditDialog'],
    rule: 'email',
    good: 'alex.tan@example.com',
    bad: [{ value: 'alex.tan', expect: 'err.email' }],
  },
  {
    field: 'Yearly income (SGD)',
    screens: ['cardApply'],
    rule: 'wholeNumber',
    good: '60000',
    bad: [
      { value: '60000.50', expect: 'err.wholeNumber' },
      { value: 'abc', expect: 'err.wholeNumber' },
    ],
  },
  {
    field: 'Required text: payee name, bank name, current password, mailing address',
    screens: ['transferOther', 'transferOverseas', 'payeeAdd', 'changePassword', 'detailsEditDialog'],
    rule: 'required',
    good: 'Any text',
    bad: [
      { value: '', expect: 'err.required' },
      { value: '   ', expect: 'err.required' },
    ],
  },
];

export interface CrossRule {
  screen: string;
  /** The rule in plain words. */
  rule: string;
  /** The message shown when the rule is broken, when there is one. */
  message?: StringKey;
}

/** Rules that depend on more than one field, or on something other than a typed value. */
export const crossRules: CrossRule[] = [
  { screen: 'login', rule: 'Log in is disabled until both fields are filled.' },
  { screen: 'login', rule: 'A wrong username or password shows a message and empties the password.', message: 'login.failed' },
  { screen: 'transferOwn', rule: 'The To account must differ from the From account.', message: 'err.sameAccount' },
  { screen: 'transferOwn', rule: 'The date picker does not allow a day before today.' },
  { screen: 'transferOther', rule: 'Purpose "Other" adds the field "Please specify", which is required.', message: 'err.required' },
  { screen: 'transferOverseas', rule: 'Payee city is required when the bank country is China.', message: 'err.required' },
  { screen: 'changePassword', rule: 'The new password must differ from the current password.', message: 'err.passwordSame' },
  { screen: 'changePassword', rule: 'The new password must be typed the same way twice.', message: 'err.passwordMismatch' },
  { screen: 'changePassword', rule: 'A wrong current password is reported after Save.', message: 'err.passwordCurrent' },
  { screen: 'cardApply', rule: 'Yearly income must reach the minimum of the chosen card: 30,000 (Classic), 50,000 (Gold), 120,000 (Platinum).', message: 'err.incomeTooLow' },
  { screen: 'cardApply', rule: 'Submit is disabled until the terms checkbox is ticked.' },
  { screen: 'documentUpload', rule: 'Only PDF, PNG and JPG files are accepted.', message: 'err.fileType' },
  { screen: 'documentUpload', rule: 'The file must not be larger than 2 MB.', message: 'err.fileSize' },
  { screen: 'notifications', rule: 'Save is disabled until a setting was changed.' },
  { screen: 'otpDialog', rule: 'Submit is disabled until all six boxes hold a digit. Any six digits are accepted.' },
  { screen: 'payeeEditDialog', rule: 'Save is disabled while the name is empty.' },
  { screen: 'promoRedeem', rule: 'Only the code DEMO-2026 is accepted; any other code shows an error after Apply.', message: 'err.promo' },
];
