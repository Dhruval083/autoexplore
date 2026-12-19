import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Locator, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

/**
 * Browser check of the sample bank itself. It walks every flow of GROUND_TRUTH.md in English
 * and in Chinese with the SAME steps, using only test ids, attributes, roles and positions,
 * never visible text. That is the proof that journeys can be language-neutral.
 * It also checks the session rules (reload, back, typed address) and the white pages.
 *
 * Run with: npm run mock:e2e
 * - Starts the sample bank itself when nothing answers on http://localhost:3000.
 * - Uses the Google Chrome that is installed on the machine, so nothing is downloaded.
 *   SMOKE_BROWSER=bundled uses Playwright's own browser (after `npx playwright install chromium`).
 * - SMOKE_HEADED=1 shows the browser window. SMOKE_SHOTS=1 saves screenshots to e2e/output/.
 */

const BASE = 'http://localhost:3000';
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shotsDir = join(appDir, 'e2e', 'output');
const fixture = join(appDir, 'e2e', 'fixtures', 'sample-upload.pdf');
const takeShots = process.env.SMOKE_SHOTS === '1';

type Language = 'en' | 'zh';

/** Errors the browser reported. The white page that fails on purpose is expected. */
const browserErrors: string[] = [];
const DELIBERATE = 'this area failed to load';
const isDeliberate = (message: string): boolean => message.includes(DELIBERATE) || message.includes('<WhitePage>');

async function ensureServer(): Promise<ViteDevServer | null> {
  try {
    const response = await fetch(BASE);
    if (response.ok) return null;
  } catch {
    // Nothing is listening: start the sample bank below.
  }
  const server = await createServer({ root: appDir, logLevel: 'error' });
  await server.listen();
  return server;
}

async function shot(page: Page, language: Language, name: string): Promise<void> {
  if (!takeShots) return;
  mkdirSync(shotsDir, { recursive: true });
  await page.screenshot({ path: join(shotsDir, `${language}-${name}.png`) });
}

async function step(name: string, run: () => Promise<void>): Promise<void> {
  const started = Date.now();
  try {
    await run();
    console.log(`  ok    ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    console.log(`  FAIL  ${name}`);
    throw error;
  }
}

async function login(page: Page, language: Language): Promise<void> {
  await page.goto(`${BASE}/`);
  await page.waitForURL('**/auth/');
  await page.click(`[data-testid="lang-${language}"]`);
  await shot(page, language, '00-login');
  const submit = page.locator('form button[type="submit"]');
  assert.equal(await submit.isDisabled(), true, 'Log in must be disabled while the fields are empty');
  await page.fill('form input[type="text"]', 'demo.user');
  await page.fill('form input[type="password"]', 'Demo@1234');
  await submit.click();
  await page.waitForURL('**/accountsDashboard');
  await page.waitForSelector('[data-testid="account-card"]');
}

/** Picks an option of the sample bank's own dropdown by its untranslated value. */
async function pick(page: Page, trigger: string | Locator, value: string): Promise<void> {
  const target = typeof trigger === 'string' ? page.locator(trigger) : trigger;
  await target.click();
  await page.click(`.DsSelect-popup [role="option"][data-value="${value}"]`);
  await page.waitForSelector('.DsSelect-popup', { state: 'detached' });
}

/** Picks an option of a stock Material UI Select by its untranslated value. */
async function pickStock(page: Page, trigger: Locator, value: string): Promise<void> {
  await trigger.click();
  await page.click(`.MuiMenu-paper [role="option"][data-value="${value}"]`);
  await page.waitForSelector('.MuiMenu-paper', { state: 'detached' });
}

async function fillOtp(page: Page): Promise<void> {
  const boxes = page.locator('.OtpDialog-boxes input');
  assert.equal(await page.locator('[data-testid="otp-submit"]').isDisabled(), true, 'OTP Submit must be disabled while the boxes are empty');
  for (let index = 0; index < 6; index += 1) await boxes.nth(index).fill(String(index + 1));
  await page.click('[data-testid="otp-submit"]');
}

async function expectFieldError(page: Page, what: string): Promise<void> {
  await page.waitForSelector('.MuiFormHelperText-root.Mui-error', { timeout: 3000 }).catch(() => {
    throw new Error(`Expected an error message: ${what}`);
  });
}

async function expectResult(page: Page, address: string): Promise<void> {
  await page.waitForURL(address);
  const reference = (await page.textContent('[data-testid="transfer-reference"]')) ?? '';
  assert.match(reference, /^DB\d{10}$/, 'The result screen must show a reference number');
}

async function goHome(page: Page): Promise<void> {
  await page.click('[data-testid="result-home"]');
  await page.waitForURL('**/accountsDashboard');
}

async function openPay(page: Page): Promise<void> {
  await page.click('[data-testid="nav-pay"]');
  await page.waitForURL('**/paymentTransfer');
  await page.waitForSelector('[data-testid="payee-table"]');
}

async function openWealth(page: Page): Promise<void> {
  await page.click('header a[href="/wealthHome"]');
  await page.waitForURL('**/wealthHome');
  await page.waitForSelector('[data-testid="wealth-srs"]', { timeout: 10000 });
}

async function openServices(page: Page): Promise<void> {
  await page.click('header a[href="/servicesHome"]');
  await page.waitForURL('**/servicesHome');
  await page.waitForSelector('[data-testid="services-change-password"]', { timeout: 10000 });
}

const textFields = (page: Page): Locator => page.locator('form [data-uds-component="TextField"] input');

async function runLanguage(page: Page, language: Language): Promise<void> {
  console.log(`\nLanguage: ${language}`);

  await step('log in', async () => {
    await login(page, language);
    await shot(page, language, '01-dashboard');
  });

  await step('PayNow to a mobile number, with a one-time password', async () => {
    await openPay(page);
    await shot(page, language, '02-pay-and-transfer');
    await page.click('[data-testid="card-paynow"]');
    await page.waitForURL('**/payNow');
    const next = page.locator('[data-testid="paynow-next"]');
    assert.equal(await next.isDisabled(), true, 'Next must be disabled on an empty form');
    await page.fill('input[name="mobileNumber"]', '81234567');
    await expectFieldError(page, 'bad mobile number');
    await page.fill('input[name="mobileNumber"]', '+6581234567');
    await pick(page, '[data-testid="paynow-from-account"]', 'acc-1');
    await page.fill('[data-testid="paynow-amount"]', '5000.01');
    await expectFieldError(page, 'amount above the daily limit');
    assert.equal(await next.isDisabled(), true, 'Next must stay disabled while a field is wrong');
    await page.fill('[data-testid="paynow-amount"]', '12.50');
    await shot(page, language, '03-paynow-form');
    await next.click();
    await page.waitForURL('**/reviewAndConfirm/paynow');
    await shot(page, language, '04-review');
    await page.click('[data-testid="review-confirm"]');
    await fillOtp(page);
    await expectResult(page, '**/transferResult/paynow');
    await shot(page, language, '05-result');
    await goHome(page);
  });

  await step('PayNow: the other three tabs show their own field', async () => {
    await openPay(page);
    await page.click('[data-testid="card-paynow"]');
    await page.waitForURL('**/payNow');
    await page.click('[data-testid="paynow-tab-nric"]');
    await page.fill('[data-testid="paynow-nric"]', 'S1234567A');
    await page.click('[data-testid="paynow-tab-uen"]');
    assert.equal(await textFields(page).count(), 4, 'The UEN tab has one more field than the other tabs');
    await page.click('[data-testid="paynow-tab-vpa"]');
    await page.fill('[data-testid="paynow-vpa"]', 'alex');
    await expectFieldError(page, 'bad virtual payment address');
    await page.click('[data-testid="nav-accounts"]');
    await page.waitForURL('**/accountsDashboard');
  });

  await step('transfer to my own account, with the date picker, no one-time password', async () => {
    await openPay(page);
    await page.locator('.DemoCard').nth(1).click();
    await page.waitForURL('**/transferToOwnAccount');
    await pick(page, '[data-testid="own-from"]', 'acc-1');
    await pick(page, '[data-name="toAccount"]', 'acc-1');
    await expectFieldError(page, 'same account on both sides');
    await pick(page, '[data-name="toAccount"]', 'acc-2');
    await page.fill('[data-testid="own-amount"]', '100');
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    // The trigger is the input's end adornment, and the days carry no date attribute (B-35): find the day by its number.
    await page.click('.DsInput-end');
    if (tomorrow.getMonth() !== today.getMonth()) await page.click('.DsDatePicker-next');
    await page.click(`.DsDatePicker-day:text-is("${tomorrow.getDate()}")`);
    await shot(page, language, '06-own-transfer-form');
    await page.click('[data-testid="own-next"]');
    await page.waitForURL('**/reviewAndConfirm/own');
    await page.click('[data-testid="review-confirm"]');
    await expectResult(page, '**/transferResult/own');
    await goHome(page);
  });

  await step('transfer to another account, purpose "Other" adds a field', async () => {
    await openPay(page);
    await page.click('[data-testid="card-transfer-other"]');
    await page.waitForURL('**/transferToOtherAccount');
    await textFields(page).nth(0).fill('Jamie Lee');
    await page.click('[data-testid="other-bank"]');
    await page.locator('.MuiAutocomplete-popper [role="option"]').nth(1).click();
    await page.fill('input[name="accountNumber"]', '0012345678');
    await pick(page, page.locator('.DsSelect-trigger').nth(0), 'acc-1');
    await page.fill('[data-testid="other-amount"]', '50');
    const before = await textFields(page).count();
    await pick(page, '[data-testid="other-purpose"]', 'OTH');
    assert.equal(await textFields(page).count(), before + 1, 'Purpose "Other" must add one field');
    const submit = page.locator('form button[type="submit"]');
    assert.equal(await submit.isDisabled(), true, 'Next must be disabled until the extra field is filled');
    await textFields(page).last().fill('Shared dinner');
    await submit.click();
    await page.waitForURL('**/reviewAndConfirm/other');
    await page.click('[data-testid="review-confirm"]');
    await fillOtp(page);
    await expectResult(page, '**/transferResult/other');
    await goHome(page);
  });

  await step('overseas transfer, payee city required for China', async () => {
    await openPay(page);
    await page.locator('.DemoCard').nth(2).click();
    await page.waitForURL('**/transferOverseas');
    await pickStock(page, page.locator('[data-testid="overseas-country"]'), 'CN');
    await textFields(page).nth(0).fill('Chen Wei');
    await textFields(page).nth(3).fill('Great Wall Bank');
    await page.fill('[data-testid="overseas-swift"]', 'gwbk');
    await expectFieldError(page, 'SWIFT code too short');
    await page.fill('[data-testid="overseas-swift"]', 'gwbkcnbj');
    assert.equal(await page.inputValue('[data-testid="overseas-swift"]'), 'GWBKCNBJ', 'The SWIFT code is turned into capitals');
    await textFields(page).nth(5).fill('62220000111122');
    await pick(page, '[data-testid="overseas-from"]', 'acc-1');
    await textFields(page).nth(6).fill('200');
    await pick(page, page.locator('.DsSelect-trigger').last(), 'FAM');
    const next = page.locator('[data-testid="overseas-next"]');
    assert.equal(await next.isDisabled(), true, 'Next must be disabled: the city is required for China');
    await page.fill('input[name="payeeCity"]', 'Shanghai');
    await shot(page, language, '07-overseas-form');
    await next.click();
    await page.waitForURL('**/reviewAndConfirm/overseas');
    await page.click('[data-testid="review-confirm"]');
    await fillOtp(page);
    await expectResult(page, '**/transferResult/overseas');
    await goHome(page);
  });

  await step('pay a bill', async () => {
    await openPay(page);
    await page.click('[data-testid="payhub-tab-bills"]');
    await page.click('[data-testid="card-pay-bill"]');
    await page.waitForURL('**/payBills');
    // The Biller field opens a dialog (B-56): press it, search, click the item, wait for the dialog to close.
    await page.click('[data-testid="bills-biller"]');
    const biller = language === 'zh' ? '城市电力' : 'City Power';
    await page.fill('[role="dialog"] input[type="text"]', biller);
    await page.locator('[role="dialog"] [role="menuitem"]:visible', { hasText: biller }).click();
    await page.waitForSelector('[role="dialog"]', { state: 'detached' });
    await page.fill('input[name="billReference"]', '1234');
    await expectFieldError(page, 'bill reference too short');
    await page.fill('input[name="billReference"]', '12345678');
    await pick(page, page.locator('.DsSelect-trigger').nth(0), 'acc-1');
    await page.fill('[data-testid="bills-amount"]', '80');
    await page.click('[data-testid="bills-next"]');
    await page.waitForURL('**/reviewAndConfirm/bills');
    await page.click('[data-testid="review-confirm"]');
    await fillOtp(page);
    await expectResult(page, '**/transferResult/bills');
    await goHome(page);
  });

  await step('save, edit and delete a payee', async () => {
    await openPay(page);
    const rows = page.locator('[data-testid="payee-table"] tbody tr');
    assert.equal(await rows.count(), 3, 'Three payees are shown at first');
    await page.click('[data-testid="payee-add"]');
    await page.waitForURL('**/payeeAdd');
    await page.fill('[data-testid="payee-name"]', 'New Payee');
    await page.locator('form .MuiAutocomplete-root input').click();
    await page.locator('.MuiAutocomplete-popper [role="option"]').first().click();
    await page.fill('input[name="accountNumber"]', '1234567');
    await page.click('[data-testid="payee-save"]');
    await page.waitForURL('**/paymentTransfer');
    await page.waitForSelector('.MuiAlert-root.MuiAlert-colorSuccess');
    await page.click('button.MuiLink-root');
    assert.equal(await rows.count(), 6, 'All six payees are shown after "Show all saved"');

    await rows.nth(0).locator('button').click();
    await page.locator('[role="menu"] [role="menuitem"]').nth(0).click();
    await page.fill('[data-testid="payee-edit-name"]', 'Renamed Payee');
    await page.click('[data-testid="payee-edit-save"]');
    await page.waitForSelector('[data-testid="payee-edit-save"]', { state: 'detached' });
    assert.equal(await rows.nth(0).locator('td').nth(0).textContent(), 'Renamed Payee');

    await rows.nth(0).locator('button').click();
    await page.locator('[role="menu"] [role="menuitem"]').nth(1).click();
    await page.click('[data-testid="payee-delete-confirm"]');
    await page.waitForSelector('[data-testid="payee-delete-confirm"]', { state: 'detached' });
    assert.equal(await rows.count(), 5, 'One payee fewer after the delete');
    await shot(page, language, '08-payees');
  });

  await step('contribute to SRS (the slow area, with its own loader)', async () => {
    await page.click('header a[href="/wealthHome"]');
    await page.waitForSelector('[data-testid="page-loader"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="wealth-srs"]', { timeout: 10000 });
    await shot(page, language, '09-wealth');
    await page.click('[data-testid="wealth-srs"]');
    await page.waitForURL('**/contributeToSRS');
    await page.click('[data-testid="srs-info-next"]');
    await page.waitForURL('**/contributeToSRS/precapture');
    await pick(page, '[data-testid="srs-from"]', 'acc-2');
    await page.fill('input[name="contributionAmount"]', '20000');
    await expectFieldError(page, 'amount above the yearly SRS limit');
    await page.fill('input[name="contributionAmount"]', '1000');
    await page.click('[data-testid="srs-next"]');
    await page.waitForURL('**/investmentsReviewConfirm');
    await page.click('[data-testid="review-confirm"]');
    await expectResult(page, '**/investmentsAcknowledgement');
    await shot(page, language, '10-srs-submitted');
    await goHome(page);
  });

  await step('Services loads with no loader: the address changes first, the old page stays', async () => {
    await page.click('header a[href="/servicesHome"]');
    await page.waitForURL('**/servicesHome');
    assert.ok((await page.locator('[data-testid="account-card"]').count()) > 0, 'The dashboard is still on screen right after the address changed');
    assert.equal(await page.locator('[role="progressbar"], [data-testid="page-loader"]').count(), 0, 'No loader is shown for Services');
    await page.waitForSelector('[data-testid="services-change-password"]', { timeout: 10000 });
    await shot(page, language, '11-services');
    await page.click('[data-testid="nav-accounts"]');
    await page.waitForSelector('[data-testid="account-card"]');
  });

  await step('change password', async () => {
    await openServices(page);
    await page.click('[data-testid="services-change-password"]');
    await page.waitForURL('**/servicesChangePassword');
    const save = page.locator('[data-testid="password-save"]');
    assert.equal(await save.isDisabled(), true, 'Save must be disabled on an empty form');
    await page.fill('[data-testid="password-current"]', 'Demo@1234');
    await page.fill('input[name="newPassword"]', 'Fresh#2026');
    await textFields(page).nth(2).fill('Different#1');
    await expectFieldError(page, 'the two new passwords differ');
    assert.equal(await save.isDisabled(), true, 'Save must stay disabled while the passwords differ');
    await textFields(page).nth(2).fill('Fresh#2026');
    await save.click();
    await page.waitForSelector('[data-testid="password-saved"]');
    await shot(page, language, '12-password-changed');
  });

  await step('manage notifications (accordion, radio group, stock dropdown)', async () => {
    await openServices(page);
    await page.locator('.DemoCard').nth(4).click();
    await page.waitForURL('**/notificationManage');
    const save = page.locator('[data-testid="notify-save"]');
    assert.equal(await save.isDisabled(), true, 'Save must be disabled until something changes');
    await page.locator('.MuiAccordionSummary-root').nth(0).click();
    await page.locator('.MuiAccordionDetails-root').nth(0).locator('input[type="radio"][value="EMAIL"]').check();
    await page.locator('.MuiAccordionSummary-root').nth(1).click();
    await pickStock(page, page.locator('.MuiAccordionDetails-root').nth(1).locator('.MuiSelect-select'), '1000');
    await shot(page, language, '13-notifications');
    await save.click();
    await page.waitForSelector('[data-testid="notify-saved"]');
    assert.equal(await save.isDisabled(), true, 'Save is disabled again after saving');
  });

  await step('upload a document', async () => {
    await openServices(page);
    await page.click('[data-testid="services-upload"]');
    await page.waitForURL('**/documentUpload');
    await pick(page, '[data-testid="upload-type"]', 'INCOME');
    const submit = page.locator('[data-testid="upload-submit"]');
    await page.setInputFiles('[data-testid="upload-input"]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not allowed') });
    await expectFieldError(page, 'file type not allowed');
    assert.equal(await submit.isDisabled(), true, 'Upload must be disabled for a file of the wrong type');
    await page.setInputFiles('[data-testid="upload-input"]', fixture);
    await submit.click();
    await page.waitForSelector('[data-testid="upload-done"]');
    assert.match((await page.textContent('[data-testid="upload-reference"]')) ?? '', /^DB\d{10}$/);
  });

  await step('apply for a card (three steps, terms checkbox)', async () => {
    await openServices(page);
    await page.click('[data-testid="services-card-apply"]');
    await page.waitForURL('**/cardApply');
    await page.locator('input[type="radio"][value="GOLD"]').check();
    await page.click('[data-testid="card-next-1"]');
    await pick(page, '[data-testid="card-employment"]', 'EMP');
    await page.fill('input[name="annualIncome"]', '40000');
    await expectFieldError(page, 'income below the minimum for the Gold Card');
    await page.fill('input[name="annualIncome"]', '60000');
    await page.locator('main .MuiButton-contained').click();
    const submit = page.locator('[data-testid="card-submit"]');
    assert.equal(await submit.isDisabled(), true, 'Submit must be disabled until the terms are accepted');
    await page.locator('[data-testid="card-terms"]').check();
    await shot(page, language, '14-card-review');
    await submit.click();
    await expectResult(page, '**/cardApplyResult');
    await goHome(page);
  });

  await step('edit a detail through a pencil button', async () => {
    await page.click('[data-testid="nav-profile"]');
    await page.waitForURL('**/yourDetails');
    await page.locator('main .MuiIconButton-root').nth(0).click();
    await page.fill('[data-testid="details-edit-value"]', '12345');
    assert.equal(await page.locator('[data-testid="details-edit-save"]').isDisabled(), true, 'Save must be disabled for a bad mobile number');
    await page.fill('[data-testid="details-edit-value"]', '+6591234567');
    await page.click('[data-testid="details-edit-save"]');
    await page.waitForSelector('[data-testid="details-edit-save"]', { state: 'detached' });
    assert.ok(((await page.textContent('main')) ?? '').includes('+6591234567'), 'The new mobile number is shown');
    await shot(page, language, '15-your-details');
  });

  await step('a reload ends the session', async () => {
    await page.reload();
    await page.waitForURL('**/auth/');
    await page.waitForSelector('form input[type="password"]');
  });

  await step('the browser back button ends the session', async () => {
    await login(page, language);
    await openPay(page);
    await page.goBack();
    await page.waitForURL('**/auth/logout');
    await page.click('[data-testid="logout-login-again"]');
    await page.waitForURL('**/auth/');
  });

  await step('a typed address ends the session', async () => {
    await login(page, language);
    await page.goto(`${BASE}/payNow`);
    await page.waitForURL('**/auth/');
    await page.waitForSelector('form input[type="password"]');
  });

  await step('Log out leads to the logged-out page', async () => {
    await login(page, language);
    await page.click('[data-testid="nav-logout"]');
    await page.waitForURL('**/auth/logout');
  });

  await step('savings bonds: Continue turns on once the three documents were opened (B-61)', async () => {
    await login(page, language);
    await openWealth(page);
    await page.click('[data-testid="wealth-bonds"]');
    await page.waitForURL('**/savingsBonds');
    const next = page.locator('[data-testid="bonds-continue"]');
    await next.waitFor();
    assert.equal(await next.isDisabled(), true, 'Continue is off at first');
    const titles = page.locator('main a:not([href])');
    assert.equal(await titles.count(), 3, 'three titles that are links with no address');
    const tabs: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const [opened] = await Promise.all([page.context().waitForEvent('page'), titles.nth(index).click()]);
      tabs.push(opened.url());
      await opened.close();
    }
    assert.ok(tabs.every((address) => address.includes('/documents/') && address.endsWith('.pdf')), `each opens a PDF: ${tabs.join(', ')}`);
    await page.waitForFunction(() => !(document.querySelector('[data-testid="bonds-continue"]') as HTMLButtonElement).disabled);
    await next.click();
    await page.waitForURL('**/savingsBondsReady');
  });

  await step('bond portfolio: the Subscribe tab above main has the Subscribe buttons (B-63)', async () => {
    await login(page, language);
    await openWealth(page);
    await page.locator('.DemoCard').nth(6).click(); // the insurance card is a button, so Bond portfolio is the seventh DemoCard
    await page.waitForURL('**/bondPortfolio');
    const tabs = page.locator('[role="tab"]');
    await tabs.first().waitFor();
    assert.equal(await tabs.count(), 3, 'three tabs');
    assert.equal(await page.locator('main [role="tab"]').count(), 0, 'the tabs are above main, not inside it');
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true', 'Portfolio is chosen first');
    // On Portfolio the icon button leads to the transactions, so the Subscribe buttons are only on the other tab.
    await tabs.nth(1).click();
    assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true', 'Subscribe is chosen');
    const buttons = page.locator('main .MuiIconButton-root');
    assert.equal(await buttons.count(), 2, 'two Subscribe buttons');
    await buttons.first().click();
    await page.waitForURL('**/bondPortfolio/subscribed');
    await page.waitForSelector('main');
  });

  await step('a white page shows nothing at all', async () => {
    await login(page, language);
    await openWealth(page);
    await page.locator('.DemoCard').nth(2).click();
    await page.waitForURL('**/unitTrusts');
    // The address changes a moment before the page does, so wait for the top menu to go.
    await page.waitForSelector('header', { state: 'detached' });
    assert.equal(await page.evaluate(() => document.body.innerText.trim()), '', 'A white page has no text');
    await shot(page, language, '16-white-page');
  });

  await step('a white page that fails while loading removes the whole app', async () => {
    await login(page, language);
    await openWealth(page);
    const before = browserErrors.length;
    await page.locator('.MuiCardActionArea-root').click();
    await page.waitForURL('**/insuranceHome');
    await page.waitForFunction(() => document.getElementById('root')?.childElementCount === 0);
    assert.ok(browserErrors.slice(before).some((message) => message.includes(DELIBERATE)), 'The failure is reported in the console');
  });
}

async function main(): Promise<void> {
  const server = await ensureServer();
  console.log(server ? 'Started the sample bank on http://localhost:3000' : 'Using the sample bank already running on http://localhost:3000');
  const channel = process.env.SMOKE_BROWSER ?? 'chrome';
  const browser = await chromium.launch({ channel: channel === 'bundled' ? undefined : channel, headless: process.env.SMOKE_HEADED !== '1' });
  let failed = false;
  try {
    for (const language of ['en', 'zh'] as const) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror', (error) => browserErrors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') browserErrors.push(message.text());
      });
      await runLanguage(page, language);
      await context.close();
    }
    const unexpected = browserErrors.filter((message) => !isDeliberate(message));
    if (unexpected.length > 0) {
      failed = true;
      console.log(`\nThe browser reported ${unexpected.length} unexpected error(s):`);
      for (const message of [...new Set(unexpected)]) console.log(`  - ${message.split('\n')[0]}`);
    } else {
      console.log('\nAll steps passed in both languages. No unexpected browser errors.');
    }
  } catch (error) {
    failed = true;
    console.error(error);
  } finally {
    await browser.close();
    await server?.close();
  }
  process.exit(failed ? 1 : 0);
}

await main();
