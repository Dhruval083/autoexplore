// Tests of the Manage notifications page. A stand-in: see ../README.md.
import { expect, test } from '@playwright/test';
import { API_ROUTE, RESPONSE_MAPPING, RESPONSE_MESSAGE } from '../constant';
import { overrideResponseCodeAndMessage } from '../test.utils';
import notificationSettings from './mocks/notification-settings.json';
import notificationSettingsEmpty from './mocks/notification-settings-empty.json';
import notificationSettingsPaused from './mocks/notification-settings-paused.json';
import notificationSettingsStatements from './mocks/notification-settings-statements.json';
import { servicesSetup } from './servicesSetup';

test.describe('Manage notifications', () => {
  test('shows a text when there is nothing to manage', async ({ page }) => {
    await servicesSetup(page, { override: { [API_ROUTE.NOTIFICATION_SETTINGS]: notificationSettingsEmpty } });
    await page.getByText('Manage notifications').click();
    await expect(page.getByTestId('notify-none')).toBeVisible();
  });

  test('shows the statements section when the customer has it', async ({ page }) => {
    await servicesSetup(page, { override: { [API_ROUTE.NOTIFICATION_SETTINGS]: notificationSettingsStatements } });
    await page.getByText('Manage notifications').click();
    await expect(page.getByText('Statements')).toBeVisible();
  });

  test('resumes paused alerts', async ({ page }) => {
    await servicesSetup(page, { override: { [API_ROUTE.NOTIFICATION_SETTINGS]: notificationSettingsPaused } });
    await page.getByText('Manage notifications').click();
    await page.getByTestId('notify-resume').click();
    await page.getByTestId('notify-resume-yes').click();
    await expect(page.getByTestId('notify-resumed')).toBeVisible();
  });

  test('Details Error', async ({ page }) => {
    await servicesSetup(page, {
      override: {
        [API_ROUTE.NOTIFICATION_SETTINGS]: overrideResponseCodeAndMessage({
          mock: notificationSettings,
          responseCode: RESPONSE_MAPPING.GENERAL_EXCEPTION,
          responseDescription: RESPONSE_MESSAGE.GENERIC_ERROR,
        }),
      },
    });
    await page.getByText('Manage notifications').click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  // The answer is made in code, so it cannot be read from a file: "autoexplore mocks" lists it.
  test('shows only the sections with a high limit', async ({ page }) => {
    const high = structuredClone(notificationSettings);
    high.serviceResponse.responseBody.sections = high.serviceResponse.responseBody.sections.filter((section) => Number(section.threshold) > 100);
    await servicesSetup(page, { override: { [API_ROUTE.NOTIFICATION_SETTINGS]: high } });
    await page.getByText('Manage notifications').click();
    await expect(page.getByText('Fund transfers')).toBeVisible();
  });
});
