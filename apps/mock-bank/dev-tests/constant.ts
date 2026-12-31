// Names shared by the front end's tests. A stand-in: see README.md.

export const RESPONSE_MAPPING = {
  SUCCESS: '00000',
  GENERAL_EXCEPTION: '99999',
  // One name for several codes: a test picks one of them.
  INVALID_TOKEN: ['10001', '10002', '10003'],
};

export const RESPONSE_MESSAGE = {
  SUCCESS: 'Success',
  GENERIC_ERROR: 'The service is not available',
};

export const API_ROUTE = {
  // Services
  NOTIFICATION_SETTINGS: '**/api/notifications/settings.json',
  NOTIFICATION_HISTORY:
    '**/api/notifications/history.json',
  // Accounts
  ACCOUNT_LIST: '**/api/accounts/list.json',
};
