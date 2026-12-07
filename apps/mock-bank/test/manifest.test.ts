import { describe, expect, it } from 'vitest';
import { pageComponents } from '../src/app/pages';
import { homePath, loginPath, screens } from '../src/app/screens';

/** The screen list is the source for both the routes and the answer key, so it must be sound. */
describe('screen list', () => {
  const pages = screens.filter((screen) => screen.kind === 'page');
  const whites = screens.filter((screen) => screen.kind === 'white');

  it('has a unique id for every screen', () => {
    const ids = screens.map((screen) => screen.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has a unique address for every page and white page', () => {
    const paths = [...pages, ...whites].map((screen) => screen.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('has a page component for every page, and no component without a page', () => {
    expect(Object.keys(pageComponents).sort()).toEqual(pages.map((screen) => screen.id).sort());
  });

  it('says for every white page how it fails', () => {
    for (const screen of whites) expect(screen.white, screen.id).toBeDefined();
  });

  it('contains the login page and the home page', () => {
    const paths = pages.map((screen) => screen.path);
    expect(paths).toContain(loginPath);
    expect(paths).toContain(homePath);
  });

  it('has at least one white page that fails while loading', () => {
    expect(whites.some((screen) => screen.white === 'error')).toBe(true);
  });
});
