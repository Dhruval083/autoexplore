// What mocks.yaml holds once it has been read, and what a browser session needs of one mock
// (docs/ARCHITECTURE.md, section 18).
import type { MockScope } from '../core/index.js';

/**
 * A response code or description as written: the name of an entry of constant.ts
 * (`GENERAL_EXCEPTION`), or the text itself (`"99999"`).
 */
export interface CodeText {
  kind: 'name' | 'text';
  value: string;
}

/** How a name of constant.ts looks when it can be written in mocks.yaml without quotes. */
export const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/;

/** One API of a mock. */
export interface MockApi {
  /** Its name in API_ROUTE. */
  api: string;
  /** The JSON file, relative to the e2e folder, with `/`. */
  file: string;
  code?: CodeText;
  description?: CodeText;
  /** HTTP status. 200 when missing. */
  status?: number;
  line: number;
}

/** One mock of mocks.yaml. */
export interface MockEntry {
  name: string;
  line: number;
  /** In the order written. */
  apis: MockApi[];
  /** From `main api:`. */
  mainApi?: string;
  skip: boolean;
  tryOn?: MockScope;
}

/** The API that decides which journeys a mock is for, and whether it was used (18.1). */
export function mainOf(entry: Pick<MockEntry, 'apis' | 'mainApi'>): MockApi {
  const named = entry.apis.find((api) => api.api === entry.mainApi);
  const withCode = [...entry.apis].reverse().find((api) => api.code !== undefined);
  return named ?? withCode ?? (entry.apis[entry.apis.length - 1] as MockApi);
}

/** One call the tool answers in its own browser. */
export interface MockAnswer {
  api: string;
  /** The address pattern from API_ROUTE. */
  pattern: string;
  matches: (address: string) => boolean;
  status: number;
  body: string;
}

/** A mock ready for a browser session. */
export interface SessionMock {
  name: string;
  /** In the order written: of two that match a call, the last one answers it, as in the team's own tests. */
  answers: MockAnswer[];
  main: MockAnswer;
  /** Changes when the mock does: its APIs, codes, or what its files hold. */
  version: string;
}

/** The answer a mock gives to a call, or undefined when the call goes to the app's own server. */
export function answerFor(mock: Pick<SessionMock, 'answers'>, address: string): MockAnswer | undefined {
  for (let index = mock.answers.length - 1; index >= 0; index -= 1) {
    const answer = mock.answers[index] as MockAnswer;
    if (answer.matches(address)) return answer;
  }
  return undefined;
}
