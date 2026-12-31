// The body of one answer: the team's JSON file, with another response code when the mock says
// so. The change is made on a copy in memory; the file is never written (18.1).

/** Where the app's services put the response code and its description. */
export const CODE_PLACE = ['serviceResponse', 'responseHeader', 'responseContext'] as const;

export type Body = { ok: true; body: string } | { ok: false; message: string };

export interface CodeChange {
  code?: string;
  description?: string;
}

/** The text of a JSON file as an answer. `shown` names the file in a message. */
export function bodyOf(text: string, change: CodeChange, shown: string): Body {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    return { ok: false, message: `${shown} is not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (change.code === undefined && change.description === undefined) return { ok: true, body: JSON.stringify(data) };
  let place: unknown = data;
  for (const key of CODE_PLACE) {
    place = place !== null && typeof place === 'object' && !Array.isArray(place) ? (place as Record<string, unknown>)[key] : undefined;
  }
  if (place === null || typeof place !== 'object' || Array.isArray(place)) {
    return { ok: false, message: `${shown} has no ${CODE_PLACE.join(' > ')}, so its response code cannot be set.` };
  }
  const context = place as Record<string, unknown>;
  if (change.code !== undefined) context['responseCode'] = change.code;
  if (change.description !== undefined) context['responseDescription'] = change.description;
  return { ok: true, body: JSON.stringify(data) };
}
