/**
 * The list of every screen in the sample bank. This file is plain data and is the single
 * source for two things:
 *   1. the routes of the app (app/routes.tsx builds one route per "page" and "white" entry);
 *   2. the answer key GROUND_TRUTH.md (scripts/build-ground-truth.ts).
 * Because both come from this list, the app and its answer key cannot drift apart.
 */

export type Area = 'auth' | 'accounts' | 'pay' | 'wealth' | 'services' | 'profile';

export type FlowKind = 'paynow' | 'own' | 'other' | 'overseas' | 'bills';

export interface ScreenDef {
  /** Key used by app/routes.tsx to find the page component. */
  id: string;
  /** Address of the page. For a dialog: the page it opens on. */
  path: string;
  area: Area;
  /** English heading, as a person would name the screen. */
  name: string;
  /** page = normal screen; white = no mock data, renders fully white; dialog = opens over a page. */
  kind: 'page' | 'white' | 'dialog';
  /** How a person gets there by clicking. */
  reachedBy: string;
  /** True when a form has to be filled in and submitted on the way. */
  behindForm: boolean;
  /** White pages only. "empty" renders nothing; "error" fails while rendering, like a remote that did not load. */
  white?: 'empty' | 'error';
  /**
   * The page draws its own `<main>`, around part of what it shows only: its title and tabs sit
   * above it, like the real app's (DECISIONS B-63). The shell's page area is then a plain box.
   */
  ownMain?: boolean;
}

const page = (id: string, path: string, area: Area, name: string, reachedBy: string, behindForm = false): ScreenDef => ({
  id,
  path,
  area,
  name,
  kind: 'page',
  reachedBy,
  behindForm,
});

const white = (id: string, path: string, area: Area, name: string, reachedBy: string, mode: 'empty' | 'error' = 'empty'): ScreenDef => ({
  id,
  path,
  area,
  name,
  kind: 'white',
  reachedBy,
  behindForm: false,
  white: mode,
});

const dialog = (id: string, path: string, area: Area, name: string, reachedBy: string, behindForm = false): ScreenDef => ({
  id,
  path,
  area,
  name,
  kind: 'dialog',
  reachedBy,
  behindForm,
});

export const flowKinds: FlowKind[] = ['paynow', 'own', 'other', 'overseas', 'bills'];

const flowNames: Record<FlowKind, string> = {
  paynow: 'PayNow',
  own: 'my accounts',
  other: 'other account',
  overseas: 'overseas',
  bills: 'bill payment',
};

export const screens: ScreenDef[] = [
  // Auth
  page('login', '/auth/', 'auth', 'Login', 'Start address of the app'),
  page('logout', '/auth/logout', 'auth', 'You have been logged out', 'Log out in the top menu (never clicked by the explorer)'),
  page('terms', '/termsAndConditions', 'auth', 'Terms and conditions', 'Shown after every login as terms.user, before the home page (never as demo.user)'),

  // Accounts
  page('dashboard', '/accountsDashboard', 'accounts', 'Accounts dashboard', 'Shown after login; Accounts in the top menu'),

  // Pay & transfer
  page('payHub', '/paymentTransfer', 'pay', 'Pay & transfer', 'Pay & transfer in the top menu'),
  page('payNow', '/payNow', 'pay', 'Transfer via PayNow', 'PayNow card on Pay & transfer'),
  page('transferOwn', '/transferToOwnAccount', 'pay', 'Transfer to my accounts', 'To my accounts card on Pay & transfer; Transfer on an account card'),
  page('transferOther', '/transferToOtherAccount', 'pay', 'Transfer to other account', 'To other account card on Pay & transfer'),
  page('transferOverseas', '/transferOverseas', 'pay', "Enter payee's details", 'Overseas transfer card on Pay & transfer'),
  page('payBills', '/payBills', 'pay', 'Pay bills', 'Pay bills tab on Pay & transfer, then Pay a bill; Pay bills on an account card'),
  page('payeeAdd', '/payeeAdd', 'pay', 'Save new payee', 'Save new payee on Pay & transfer'),
  ...flowKinds.map((kind) =>
    page(`review-${kind}`, `/reviewAndConfirm/${kind}`, 'pay', `Review and confirm (${flowNames[kind]})`, 'Next on the form', true),
  ),
  ...flowKinds.map((kind) =>
    page(`result-${kind}`, `/transferResult/${kind}`, 'pay', `Successful (${flowNames[kind]})`, 'Confirm on the review screen', true),
  ),
  dialog('otpDialog', '/reviewAndConfirm/*', 'pay', 'Verify yourself (one-time password)', 'Confirm on a review screen, except for transfers to my accounts', true),
  dialog('payeeMenu', '/paymentTransfer', 'pay', 'Payee options menu', 'Three-dot button on a saved payee row'),
  dialog('payeeEditDialog', '/paymentTransfer', 'pay', 'Edit payee', 'Edit in the payee options menu'),
  dialog('payeeDeleteDialog', '/paymentTransfer', 'pay', 'Delete payee?', 'Delete in the payee options menu'),
  white('transferLimits', '/transferLimits', 'pay', 'Update transfer limits', 'Update transfer limits link on Pay & transfer; Transfer limits card on Services'),
  white('billerManage', '/billerManage', 'pay', 'Manage billers', 'Pay bills tab on Pay & transfer, then Manage billers'),
  white('payCardBill', '/payCardBill', 'pay', 'Pay card bill', 'Pay card bill on a card account on the dashboard'),

  // Wealth
  page('wealthHome', '/wealthHome', 'wealth', 'Wealth', 'Wealth in the top menu'),
  page('srsInfo', '/contributeToSRS', 'wealth', 'Contribute to SRS Account (information)', 'Contribute to SRS card on Wealth'),
  page('srsForm', '/contributeToSRS/precapture', 'wealth', 'Contribute to SRS Account (form)', 'Next on the information page'),
  page('srsReview', '/investmentsReviewConfirm', 'wealth', 'Review and confirm (SRS)', 'Next on the SRS form', true),
  page('srsAck', '/investmentsAcknowledgement', 'wealth', 'Submitted (SRS)', 'Confirm on the SRS review screen', true),
  page('bondDocuments', '/savingsBonds', 'wealth', 'Read these before you continue', 'Savings bonds card on Wealth'),
  page('bondReady', '/savingsBondsReady', 'wealth', 'Ready to subscribe (savings bonds)', 'Continue on Read these before you continue, once all three documents are open', true),
  { ...page('bondPortfolio', '/bondPortfolio', 'wealth', 'Bond portfolio', 'Bond portfolio card on Wealth'), ownMain: true },
  page('bondTransactions', '/bondPortfolio/transactions', 'wealth', 'Bond transactions', 'View transactions on a bond in the Portfolio tab of Bond portfolio'),
  // Subscribe sends a request with no fields, like Continue before bondReady: the page is the end of a flow.
  page('bondSubscribed', '/bondPortfolio/subscribed', 'wealth', 'Subscription received (bond portfolio)', 'Subscribe on a bond in the Subscribe tab of Bond portfolio', true),
  white('unitTrusts', '/unitTrusts', 'wealth', 'Unit trusts', 'Unit trusts card on Wealth'),
  white('fixedDeposits', '/fixedDeposits', 'wealth', 'Fixed deposits', 'Fixed deposits card on Wealth'),
  white('insuranceHome', '/insuranceHome', 'wealth', 'Insurance', 'Insurance card on Wealth', 'error'),
  white('goldSilver', '/goldSilver', 'wealth', 'Gold & silver', 'Gold & silver card on Wealth'),
  white('roboInvest', '/roboInvest', 'wealth', 'Robo-invest', 'Robo-invest card on Wealth'),

  // Services
  page('servicesHome', '/servicesHome', 'services', 'Services', 'Services in the top menu'),
  page('notifications', '/notificationManage', 'services', 'Manage notifications', 'Manage notifications card on Services'),
  page('changePassword', '/servicesChangePassword', 'services', 'Change password', 'Change password card on Services'),
  page('documentUpload', '/documentUpload', 'services', 'Upload a document', 'Upload a document card on Services'),
  page('cardApply', '/cardApply', 'services', 'Apply for a card (three steps on one address)', 'Apply for a card on Services'),
  page('cardApplyResult', '/cardApplyResult', 'services', 'Application received', 'Submit on step 3 of Apply for a card', true),
  page('promoRedeem', '/promoRedeem', 'services', 'Redeem a promo code', 'Redeem a promo code card on Services'),
  white('deviceManage', '/deviceManage', 'services', 'Manage devices', 'Manage devices card on Services'),
  white('cardActivate', '/cardActivate', 'services', 'Activate card', 'Activate card on Services'),
  white('eStatements', '/eStatements', 'services', 'eStatements', 'eStatements card on Services'),
  white('standingInstruction', '/standingInstruction', 'services', 'Standing instructions', 'Standing instructions card on Services'),

  // Profile
  page('yourDetails', '/yourDetails', 'profile', 'Your details', 'Profile icon in the top menu; Your details card on Services'),
  dialog('detailsEditDialog', '/yourDetails', 'profile', 'Edit a detail', 'Pencil button beside a detail'),
];

/** Logging in is not counted as a form here: every journey starts with the shared login flow. */
export const homePath = '/accountsDashboard';
export const loginPath = '/auth/';
export const logoutPath = '/auth/logout';
/** Shown after login to terms.user only, until Accept (DECISIONS B-55). */
export const termsPath = '/termsAndConditions';
