// Helpers of the front end's tests. A stand-in: see README.md.
import type { Page } from '@playwright/test';

export async function setMockAPI(page: Page, mocks: Record<string, unknown>, status = 200) {
  for (const [route, json] of Object.entries(mocks)) {
    await page.route(route, (call) => call.fulfill({ status, json }));
  }
}

/** An answer as the services give it: the code and its text sit in the header. */
interface ServiceAnswer {
  serviceResponse: { responseHeader: { responseContext: { responseCode: string; responseDescription?: string } } };
}

/** Sets the response code and text of an answer, in place. */
export function overrideResponseCodeAndMessage<Answer extends ServiceAnswer>({ mock, responseCode, responseDescription }: { mock: Answer; responseCode: string; responseDescription?: string }) {
  mock.serviceResponse.responseHeader.responseContext.responseCode = responseCode;
  mock.serviceResponse.responseHeader.responseContext.responseDescription = responseDescription;
  return mock;
}
