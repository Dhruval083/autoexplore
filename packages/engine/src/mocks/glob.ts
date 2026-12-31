// Address patterns such as `**/product/card/detail`, matched the way Playwright matches them,
// because the team's own tests hand the same patterns to Playwright (18.3): `**` is any text,
// `*` any text without a `/`, `{a,b}` either of the two, and a `?` is a plain question mark.

const SPECIAL = /[$^+.*()|\\?{}[\]]/g;

/** The pattern as a regular expression. Throws when its braces do not fit together. */
export function patternToRegExp(pattern: string): RegExp {
  let source = '^';
  let inGroup = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] as string;
    if (character === '\\' && index + 1 < pattern.length) {
      index += 1;
      source += (pattern[index] as string).replace(SPECIAL, '\\$&');
    } else if (character === '*') {
      const before = pattern[index - 1];
      let stars = 1;
      while (pattern[index + 1] === '*') {
        stars += 1;
        index += 1;
      }
      if (stars === 1) source += '[^/]*';
      else if (pattern[index + 1] === '/') {
        index += 1;
        source += before === '/' ? '(?:.+/)?' : '.*/';
      } else source += '.*';
    } else if (character === '{') {
      if (inGroup) throw new Error(`"${pattern}" has a { inside a { }.`);
      inGroup = true;
      source += '(?:';
    } else if (character === '}') {
      if (!inGroup) throw new Error(`"${pattern}" has a } without a {.`);
      inGroup = false;
      source += ')';
    } else if (character === ',' && inGroup) source += '|';
    else source += character.replace(SPECIAL, '\\$&');
  }
  if (inGroup) throw new Error(`"${pattern}" has a { without a }.`);
  return new RegExp(`${source}$`);
}

/** Tells whether a pattern matches an address. One that starts with neither `*` nor `http:` is read from the app's base address. */
export function patternMatcher(pattern: string, baseUrl: string): (address: string) => boolean {
  const { origin, pathname } = new URL(baseUrl);
  const whole = pattern.startsWith('*') || /^[a-z][a-z0-9+.-]*:/i.test(pattern) ? pattern : pattern.startsWith('/') ? `${origin}${pattern}` : `${origin}${pathname.replace(/[^/]*$/, '')}${pattern.replace(/^\.\//, '')}`;
  const expression = patternToRegExp(whole);
  return (address) => expression.test(address);
}

/** The address without its `?...` part. */
export function withoutQuery(address: string): string {
  return address.replace(/[?#].*$/, '');
}

/** True when the address would match if its `?...` part were not there: a pattern that lacks a `*` at its end. */
export function matchesButForQuery(matches: (address: string) => boolean, address: string): boolean {
  return address.includes('?') && !matches(address) && matches(withoutQuery(address));
}
