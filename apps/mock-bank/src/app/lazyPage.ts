import { lazy, type ComponentType } from 'react';
import type { Area } from './screens';

/**
 * How long the first visit to each area takes, in milliseconds. This imitates the real app's
 * micro-frontends, which are downloaded the first time an area is opened (SITE_NOTES section 1).
 * A new login starts a new document, so every session pays the delay once per area.
 */
export const areaFirstLoadDelay: Record<Area, number> = {
  auth: 0,
  accounts: 200,
  pay: 600,
  wealth: 2500,
  services: 1200,
  profile: 400,
};

/**
 * What a person sees while a page of an area is being loaded.
 * - "spinner": Material UI's CircularProgress, which has role="progressbar".
 * - "dots": the sample bank's own loader, with no role and no Material UI class.
 * - "none": no loading indicator at all. The address changes at once, but the page area keeps
 *   showing the previous page (or stays empty) until the new page is ready. This is what
 *   React Router 7 does by default with lazily loaded pages, so the real app may do the same.
 */
export type LoaderKind = 'spinner' | 'dots' | 'none';

export const areaLoader: Record<Area, LoaderKind> = {
  auth: 'none',
  accounts: 'none',
  pay: 'spinner',
  wealth: 'dots',
  services: 'none',
  profile: 'none',
};

const areaReady = new Map<Area, Promise<void>>();

function waitForArea(area: Area): Promise<void> {
  let ready = areaReady.get(area);
  if (!ready) {
    ready = new Promise((resolve) => setTimeout(resolve, areaFirstLoadDelay[area]));
    areaReady.set(area, ready);
  }
  return ready;
}

/** A lazily loaded page that also waits for its area's first-load delay. */
export function lazyPage<Props extends object>(
  area: Area,
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  return lazy(async () => {
    const [module] = await Promise.all([load(), waitForArea(area)]);
    return module;
  });
}
