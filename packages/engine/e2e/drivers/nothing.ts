// Plays a person who opens the recorder and does nothing in the browser.
export default async function person(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 300));
}
