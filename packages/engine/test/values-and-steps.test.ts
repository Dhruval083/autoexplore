import { describe, expect, it } from 'vitest';
import { parseOption } from '../src/core/adapters/choose.js';
import { resolveDate } from '../src/core/adapters/date.js';
import { routeMatches } from '../src/core/commands/helpers.js';
import { envNameFor, MASK, Values } from '../src/core/config/values.js';
import { asStepFailure, StepFailure } from '../src/core/failure.js';
import { formatProblem, hasErrors } from '../src/core/problems.js';

const day = (date: Date | undefined): string =>
  date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : 'none';

describe('dates on a "date:" line', () => {
  const now = new Date(2026, 11, 30, 15, 45); // 30 December 2026, in the afternoon

  it('counts relative dates from today', () => {
    expect(day(resolveDate('today', now))).toBe('2026-12-30');
    expect(day(resolveDate('tomorrow', now))).toBe('2026-12-31');
    expect(day(resolveDate('in 2 days', now))).toBe('2027-01-01');
    expect(day(resolveDate('in 1 week', now))).toBe('2027-01-06');
    expect(day(resolveDate('In 7 Days', now))).toBe('2027-01-06');
  });

  it('keeps "in N months" inside the month it lands in', () => {
    expect(day(resolveDate('in 2 months', now))).toBe('2027-02-28');
    expect(day(resolveDate('in 1 month', new Date(2027, 0, 15)))).toBe('2027-02-15');
  });

  it('reads fixed days and refuses days that do not exist', () => {
    expect(day(resolveDate('2027-01-15', now))).toBe('2027-01-15');
    expect(resolveDate('2027-02-30', now)).toBeUndefined();
    expect(resolveDate('15/01/2027', now)).toBeUndefined();
    expect(resolveDate('next friday', now)).toBeUndefined();
  });
});

describe('the "option:" line', () => {
  it('reads positions, values and random', () => {
    expect(parseOption('2')).toEqual({ by: 'position', position: 2 });
    expect(parseOption('first')).toEqual({ by: 'position', position: 1 });
    expect(parseOption('last')).toEqual({ by: 'position', position: 'last' });
    expect(parseOption('value=OTH')).toEqual({ by: 'value', value: 'OTH' });
    expect(parseOption('random')).toEqual({ by: 'random' });
  });

  it('refuses anything that reads visible text', () => {
    expect(parseOption('0')).toBeUndefined();
    expect(parseOption('Savings account')).toBeUndefined();
    expect(parseOption('value=')).toBeUndefined();
  });
});

describe('the "route:" line', () => {
  it('compares addresses part by part', () => {
    expect(routeMatches('/payNow', '/payNow')).toBe(true);
    expect(routeMatches('/payNow', '/payNow/')).toBe(true);
    expect(routeMatches('/payNow', '/payNow?step=2#top')).toBe(true);
    expect(routeMatches('/payNow', '/payNow/review')).toBe(false);
    expect(routeMatches('/payees/*/edit', '/payees/42/edit')).toBe(true);
    expect(routeMatches('/payees/*', '/payees/42/edit')).toBe(false);
    expect(routeMatches('/paynow', '/payNow')).toBe(false);
  });
});

describe('values written as ${...}', () => {
  const secrets = { login: { username: 'demo.user', password: 'Demo@1234' } };
  const settings = { app: { 'base url': 'http://localhost:3000' } };

  it('fills in secrets and settings', () => {
    const values = new Values(secrets, settings, {});
    expect(values.resolve('${login.username}')).toBe('demo.user');
    expect(values.resolve('${ app.base url }/auth/')).toBe('http://localhost:3000/auth/');
    expect(values.resolve('plain text')).toBe('plain text');
  });

  it('lets the environment replace the secrets file', () => {
    expect(envNameFor('login.password')).toBe('AUTOEXPLORE_LOGIN_PASSWORD');
    const values = new Values({}, settings, { AUTOEXPLORE_LOGIN_PASSWORD: 'FromEnv#9' });
    expect(values.resolve('${login.password}')).toBe('FromEnv#9');
    expect(values.usesSecret('${login.password}')).toBe(true);
    expect(values.mask('typed FromEnv#9 here')).toBe(`typed ${MASK} here`);
  });

  it('names a value that is missing and offers the closest one', () => {
    const values = new Values(secrets, settings, {});
    expect(values.missing('${login.username}')).toEqual([]);
    expect(values.missing('${login.pasword}')).toEqual(['"${login.pasword}" has no value in the config or the secrets file. Did you mean "${login.password}"?']);
    expect(() => values.resolve('${nothing.here}')).toThrow('has no value');
  });

  it('never prints a secret', () => {
    const values = new Values(secrets, settings, {});
    expect(values.usesSecret('${login.password}')).toBe(true);
    expect(values.usesSecret('${app.base url}')).toBe(false);
    expect(values.mask('filled Demo@1234 for demo.user at http://localhost:3000')).toBe(`filled ${MASK} for ${MASK} at http://localhost:3000`);
  });
});

describe('failures and problems', () => {
  it('turns browser errors into plain failures', () => {
    expect(asStepFailure(new StepFailure('not found', 'x')).code).toBe('not found');
    expect(asStepFailure(new Error('locator.click: Timeout 5000ms exceeded.\n  - <div> intercepts pointer events')).message).toContain('covers the element');
    expect(asStepFailure(new Error('locator.fill: Timeout 5000ms exceeded.\n  - element is not enabled')).code).toBe('disabled');
    expect(asStepFailure(new Error('locator.click: Timeout 5000ms exceeded.')).code).toBe('timeout');
    expect(asStepFailure('boom').code).toBe('action failed');
  });

  it('writes a problem with its file, line and hint', () => {
    const problem = { file: '/w/journeys/a.yaml', line: 7, severity: 'error' as const, message: 'unknown command "clik".', hint: 'See the list.' };
    expect(formatProblem(problem, 'journeys/a.yaml')).toBe('journeys/a.yaml, line 7: unknown command "clik".\n  See the list.');
    expect(formatProblem({ ...problem, severity: 'warning', hint: undefined }, 'a.yaml')).toBe('a.yaml, line 7: warning: unknown command "clik".');
    expect(hasErrors([{ ...problem, severity: 'warning' }])).toBe(false);
    expect(hasErrors([problem])).toBe(true);
  });
});
