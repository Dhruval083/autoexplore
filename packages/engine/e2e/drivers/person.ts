// Helpers for the scripts that play a person while `autoexplore record` listens
// (docs/DECISIONS.md, B-27). They click and type the way a person does: real mouse and
// keyboard events, at a human pace, and nothing is set through the page's own code.
import type { Page } from 'playwright';

export interface Person {
  /** Waits a moment, the way a person looks before the next move. */
  pause(ms?: number): Promise<void>;
  click(selector: string, index?: number): Promise<void>;
  /** Clicks into a field and types the text, key by key. */
  type(selector: string, text: string, index?: number): Promise<void>;
  /** Empties a field with the keyboard and types the text. */
  retype(selector: string, text: string, index?: number): Promise<void>;
  press(key: string): Promise<void>;
  /** Opens a dropdown and clicks the option with this value. */
  choose(selector: string, value: string, index?: number): Promise<void>;
  /** Waits until the address ends this way and the page has had time to show. */
  arrive(address: string): Promise<void>;
  /** Waits until this element is on the page. */
  see(selector: string): Promise<void>;
  /** Turns the mouse wheel over a box, a little at a time, until the box has been scrolled to its end. */
  scroll(selector: string, index?: number): Promise<void>;
}

export function personOn(page: Page): Person {
  const pause = (ms = 250): Promise<void> => page.waitForTimeout(ms);
  const at = (selector: string, index = 0) => page.locator(selector).nth(index);
  return {
    pause,
    async click(selector, index) {
      await at(selector, index).click();
      await pause();
    },
    async type(selector, text, index) {
      await at(selector, index).click();
      await page.keyboard.type(text, { delay: 25 });
      await pause();
    },
    async retype(selector, text, index) {
      await at(selector, index).click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Delete');
      await page.keyboard.type(text, { delay: 25 });
      await pause();
    },
    async press(key) {
      await page.keyboard.press(key);
      await pause();
    },
    async choose(selector, value, index) {
      await at(selector, index).click();
      await pause(150);
      await page.locator(`[role="option"][data-value="${value}"]`).first().click();
      await pause();
    },
    async arrive(address) {
      await page.waitForURL(`**${address}`);
      await pause(700);
    },
    async see(selector) {
      await page.locator(selector).first().waitFor();
      await pause(500);
    },
    async scroll(selector, index) {
      const box = at(selector, index);
      const bounds = await box.boundingBox();
      if (!bounds) throw new Error(`${selector} is not shown, so it cannot be scrolled.`);
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      const atEnd = (): Promise<boolean> => box.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2);
      for (let turn = 0; turn < 100 && !(await atEnd()); turn += 1) {
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(40);
      }
      if (!(await atEnd())) throw new Error(`${selector} did not reach its end.`);
      await pause(450);
    },
  };
}
