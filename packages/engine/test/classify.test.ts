import { describe, expect, it } from 'vitest';
import { StepFailure } from '../src/core/failure.js';
import { failureReasons } from '../src/report/results.js';
import { classify, type FailureFacts } from '../src/runner/classify.js';

function facts(failure: StepFailure, extra: Partial<FailureFacts> = {}): FailureFacts {
  return { failure, blank: false, appErrors: [], invalidFields: [], expectsErrors: false, unsettled: [], ...extra };
}

const notFound = new StepFailure('not found', 'No element matches "testid=next".', ['Closest test ids here: next-button']);

describe('the failure classifier', () => {
  it('names each kind of failure when nothing else is known', () => {
    expect(classify(facts(notFound))).toEqual({ reason: 'Element not found', message: 'No element matches "testid=next".', detail: ['Closest test ids here: next-button'] });
    expect(classify(facts(new StepFailure('wrong screen', 'x'))).reason).toBe('Wrong screen');
    expect(classify(facts(new StepFailure('disabled', 'x'))).reason).toBe('Element disabled');
    expect(classify(facts(new StepFailure('check failed', 'x'))).reason).toBe('Check failed');
    expect(classify(facts(new StepFailure('action failed', 'x'))).reason).toBe('Step could not be done');
    expect(classify(facts(new StepFailure('timeout', 'x'))).reason).toBe('Timeout');
    expect(classify(facts(new StepFailure('blank page', 'x'))).reason).toBe('Blank page');
  });

  it('only ever answers with a reason from the fixed list', () => {
    const codes = ['not found', 'wrong screen', 'blank page', 'disabled', 'check failed', 'action failed', 'timeout', 'flow failed', 'file error'] as const;
    for (const code of codes) expect(failureReasons).toContain(classify(facts(new StepFailure(code, 'x'))).reason);
  });

  it('puts a blank page before everything else that happened on the page', () => {
    const result = classify(facts(notFound, { blank: true, appErrors: ['TypeError: x is undefined'], invalidFields: [{ target: 'name=amount', kind: 'textbox' }] }));
    expect(result.reason).toBe('Blank page');
    expect(result.detail).toContain('The app reported: TypeError: x is undefined');
    expect(result.detail[0]).toBe('The step failed with: No element matches "testid=next".');
  });

  it('blames an error the app reported before the missing element', () => {
    const result = classify(facts(notFound, { appErrors: ['500 from /api/transfer', 'TypeError: y'], unsettled: ['requests were still being answered'] }));
    expect(result.reason).toBe('App error');
    expect(result.message).toBe('The app reported an error: 500 from /api/transfer');
    expect(result.detail.slice(0, 2)).toEqual(['Also: TypeError: y', 'The step then failed with: No element matches "testid=next".']);
  });

  it('spots an address that changed while the page did not', () => {
    const result = classify(facts(notFound, { addressNotPage: '/services', invalidFields: [{ target: 'name=a', kind: 'textbox' }] }));
    expect(result.reason).toBe('Address changed, page did not');
    expect(result.message).toContain('/services');
  });

  it('blames a field the app marks as invalid, unless the journey is checking for it', () => {
    const invalid = [{ target: 'name=mobileNumber', kind: 'textbox' as const }];
    const result = classify(facts(new StepFailure('wrong screen', 'The page is on /payNow, not on /review.'), { invalidFields: invalid }));
    expect(result.reason).toBe('Unexpected validation error');
    expect(result.message).toBe('The app marks a field as invalid: name=mobileNumber.');
    expect(classify(facts(notFound, { invalidFields: invalid, expectsErrors: true })).reason).toBe('Element not found');
    expect(classify(facts(new StepFailure('action failed', 'x'), { invalidFields: invalid })).reason).toBe('Step could not be done');
    expect(classify(facts(notFound, { invalidFields: [...invalid, { target: 'testid=amount-input', kind: 'textbox' }] })).message).toBe(
      'The app marks 2 fields as invalid: name=mobileNumber, testid=amount-input.',
    );
  });

  it('makes a wait that ran out the reason only when a later step fails', () => {
    const unsettled = ['a loading indicator was still showing'];
    expect(classify(facts(notFound, { unsettled }))).toMatchObject({ reason: 'Timeout', message: 'The page did not go quiet before this step: a loading indicator was still showing.' });
    expect(classify(facts(new StepFailure('check failed', 'x'), { unsettled })).reason).toBe('Check failed');
  });

  it('marks a failure inside a shared flow, and keeps what went wrong', () => {
    const result = classify(facts(notFound, { inFlow: 'common/login' }));
    expect(result.reason).toBe('Shared flow failed');
    expect(result.message).toBe('The shared flow "common/login" failed, so the journey could not run. Element not found: No element matches "testid=next".');
    expect(classify(facts(new StepFailure('file error', 'The file has mistakes.'), { inFlow: 'common/login' })).reason).toBe('Journey file error');
  });
});
