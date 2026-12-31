// Opens the Services area with its default answers, and those a test swaps in on top.
import type { Page } from '@playwright/test';
import { API_ROUTE } from '../constant';
import { setMockAPI } from '../test.utils';
import notificationSettings from './mocks/notification-settings.json';

export async function servicesSetup(page: Page, { override = {} }: { override?: Record<string, unknown> } = {}) {
  await setMockAPI(page, { [API_ROUTE.NOTIFICATION_SETTINGS]: notificationSettings, ...override });
  await page.goto('/servicesHome');
}
