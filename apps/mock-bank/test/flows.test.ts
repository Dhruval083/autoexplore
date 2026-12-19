import { describe, expect, it } from 'vitest';
import { crossRules, flows, negativeCases } from '../src/app/flows';
import { screens } from '../src/app/screens';
import { fieldRules } from '../src/data/fieldRules';
import { strings } from '../src/i18n/strings';

const screenIds = new Set(screens.map((screen) => screen.id));

/** The answer key must describe the real app: real screens, real rules, real messages. */
describe('flow list', () => {
  it('has a unique id for every flow', () => {
    const ids = flows.map((flow) => flow.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('names only screens that exist', () => {
    for (const flow of flows) {
      for (const id of flow.path) expect(screenIds.has(id), `${flow.id}: ${id}`).toBe(true);
    }
  });

  it('starts every flow on the dashboard, right after login', () => {
    for (const flow of flows) expect(flow.path[0], flow.id).toBe('dashboard');
  });

  it('marks a flow as needing a one-time password exactly when it passes the dialog', () => {
    for (const flow of flows) expect(flow.path.includes('otpDialog'), flow.id).toBe(flow.otp);
  });

  it('covers every page that has content', () => {
    const visited = new Set(flows.flatMap((flow) => flow.path));
    // B-63: Bond transactions is a side page, reached by View transactions on the Portfolio tab of
    // Bond portfolio. It is no journey of its own (the answer key counts 28 positive journeys).
    const SIDE_PAGES = new Set(['bondTransactions']);
    const unvisited = screens.filter((screen) => screen.kind !== 'white' && screen.area !== 'auth' && !visited.has(screen.id) && !SIDE_PAGES.has(screen.id));
    expect(unvisited.map((screen) => screen.id)).toEqual([]);
  });
});

describe('negative cases', () => {
  it('names only screens that exist', () => {
    for (const item of negativeCases) {
      for (const id of item.screens) expect(screenIds.has(id), `${item.field}: ${id}`).toBe(true);
    }
  });

  it('gives a good value that the real rule accepts', () => {
    for (const item of negativeCases) expect(fieldRules[item.rule](item.good), item.field).toBeNull();
  });

  it('gives bad values that the real rule rejects with the stated message', () => {
    for (const item of negativeCases) {
      for (const bad of item.bad) expect(fieldRules[item.rule](bad.value), `${item.field}: "${bad.value}"`).toBe(bad.expect);
    }
  });

  it('has a negative case for every field rule', () => {
    const used = new Set(negativeCases.map((item) => item.rule));
    expect(Object.keys(fieldRules).filter((rule) => !used.has(rule as keyof typeof fieldRules))).toEqual([]);
  });
});

describe('rules across fields', () => {
  it('names only screens and messages that exist', () => {
    for (const item of crossRules) {
      expect(screenIds.has(item.screen), item.screen).toBe(true);
      if (item.message) expect(strings[item.message], item.message).toBeDefined();
    }
  });
});
