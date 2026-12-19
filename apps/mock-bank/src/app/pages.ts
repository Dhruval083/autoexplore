import type { ComponentType, LazyExoticComponent } from 'react';
import { lazyPage } from './lazyPage';
import { flowKinds } from './screens';

export type PageComponent = LazyExoticComponent<ComponentType>;

const review = lazyPage('pay', () => import('../pages/pay/ReviewPage'));
const result = lazyPage('pay', () => import('../pages/pay/ResultPage'));

/**
 * The page component of every screen of kind "page" in app/screens.ts, by screen id.
 * Each one is loaded lazily, with its area's first-load delay. test/manifest.test.ts checks
 * that this table and the screen list name exactly the same pages.
 */
export const pageComponents: Record<string, PageComponent> = {
  login: lazyPage('auth', () => import('../pages/auth/LoginPage')),
  logout: lazyPage('auth', () => import('../pages/auth/LogoutPage')),
  terms: lazyPage('auth', () => import('../pages/auth/TermsPage')),

  dashboard: lazyPage('accounts', () => import('../pages/accounts/DashboardPage')),

  payHub: lazyPage('pay', () => import('../pages/pay/PayHubPage')),
  payNow: lazyPage('pay', () => import('../pages/pay/PayNowPage')),
  transferOwn: lazyPage('pay', () => import('../pages/pay/TransferOwnPage')),
  transferOther: lazyPage('pay', () => import('../pages/pay/TransferOtherPage')),
  transferOverseas: lazyPage('pay', () => import('../pages/pay/TransferOverseasPage')),
  payBills: lazyPage('pay', () => import('../pages/pay/PayBillsPage')),
  payeeAdd: lazyPage('pay', () => import('../pages/pay/PayeeAddPage')),
  ...Object.fromEntries(flowKinds.map((kind) => [`review-${kind}`, review])),
  ...Object.fromEntries(flowKinds.map((kind) => [`result-${kind}`, result])),

  wealthHome: lazyPage('wealth', () => import('../pages/wealth/WealthHomePage')),
  srsInfo: lazyPage('wealth', () => import('../pages/wealth/SrsInfoPage')),
  srsForm: lazyPage('wealth', () => import('../pages/wealth/SrsFormPage')),
  srsReview: lazyPage('wealth', () => import('../pages/wealth/SrsReviewPage')),
  srsAck: lazyPage('wealth', () => import('../pages/wealth/SrsAckPage')),
  bondDocuments: lazyPage('wealth', () => import('../pages/wealth/BondDocumentsPage')),
  bondReady: lazyPage('wealth', () => import('../pages/wealth/BondReadyPage')),
  bondPortfolio: lazyPage('wealth', () => import('../pages/wealth/BondPortfolioPage')),
  bondTransactions: lazyPage('wealth', () => import('../pages/wealth/BondTransactionsPage')),
  bondSubscribed: lazyPage('wealth', () => import('../pages/wealth/BondSubscribedPage')),

  servicesHome: lazyPage('services', () => import('../pages/services/ServicesHomePage')),
  notifications: lazyPage('services', () => import('../pages/services/NotificationsPage')),
  changePassword: lazyPage('services', () => import('../pages/services/ChangePasswordPage')),
  documentUpload: lazyPage('services', () => import('../pages/services/DocumentUploadPage')),
  cardApply: lazyPage('services', () => import('../pages/services/CardApplyPage')),
  cardApplyResult: lazyPage('services', () => import('../pages/services/CardApplyResultPage')),
  promoRedeem: lazyPage('services', () => import('../pages/services/PromoCodePage')),

  yourDetails: lazyPage('profile', () => import('../pages/profile/YourDetailsPage')),
};
