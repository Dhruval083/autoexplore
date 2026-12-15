// The messages the page listener (inpage.ts) sends to the step builder (steps.ts): one per
// thing the person did. Only types live here, so the page script stays free of imports.
import type { ElementDescription, ScreenFacts } from '../core/index.js';

/** An element as the listener saw it when the person used it. */
export interface SeenElement extends ElementDescription {
  /** The same for the same element for as long as the page stays loaded. */
  id: string;
}

export type RecorderEvent =
  /** The page shows a new screen, or the same screen got its heading. Sent once the page is quiet. */
  | { type: 'screen'; screen: ScreenFacts }
  | { type: 'click'; screen: ScreenFacts; element: SeenElement }
  /** The text a field holds after a key was pressed in it. Sent again as the text grows. */
  | { type: 'typed'; screen: ScreenFacts; element: SeenElement; value: string }
  /**
   * An option was picked from a dropdown, an autocomplete or a radio group. `option` is as an
   * `option:` line takes it. From a dialog to pick from, `search` may stand instead: the words of
   * the option, as a `search:` line takes them (B-56).
   */
  | { type: 'chosen'; screen: ScreenFacts; element: SeenElement; option?: string; search?: string }
  /** A day was picked in a calendar. `time` is that day's local midnight, in milliseconds. */
  | { type: 'date'; screen: ScreenFacts; element: SeenElement; time: number }
  | { type: 'checked'; screen: ScreenFacts; element: SeenElement; on: boolean }
  /** The click before this opened the browser's file window. It is not a step by itself. */
  | { type: 'chooser' }
  | { type: 'file'; screen: ScreenFacts; element: SeenElement }
  /** A key that does something by itself. `element` is the field it was pressed in, if any. */
  | { type: 'key'; screen: ScreenFacts; key: string; element: SeenElement | null }
  /**
   * The person scrolled a box (`element`), or the page or a box with no target of its own
   * (null), to its end, and that turned on something that was off (B-55).
   */
  | { type: 'scrolled'; screen: ScreenFacts; element: SeenElement | null }
  /** A click that is not written as a step, because a replay could not do it. `why` is one of a fixed list. */
  | { type: 'left out'; screen: ScreenFacts; why: LeftOutReason };

/** Why a click is not written. Fixed words: they hold no page text. */
export type LeftOutReason = 'a link to another site' | 'a link that opens a new tab';
