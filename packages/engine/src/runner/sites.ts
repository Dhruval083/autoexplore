// Which addresses the browser may reach (docs/ARCHITECTURE.md, 6.7, and DECISIONS B-42).
// A request to any other host is stopped inside the browser before it leaves the machine, so
// an office proxy never asks for a password in the middle of a run. Plain logic.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** True when a host is this computer: localhost, a loopback address, or a name under `.localhost`. */
export function isLocalHost(host: string): boolean {
  const name = host.toLowerCase();
  return LOCAL_HOSTS.has(name) || name.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(name);
}

/** True when an entry of `allow sites` names the host: the same name, or `*.example.com` for the names under it. */
function allowedBy(entry: string, host: string): boolean {
  if (entry.startsWith('*.')) {
    const parent = entry.slice(2);
    return host === parent || host.endsWith(`.${parent}`);
  }
  return host === entry;
}

/**
 * True when the browser may load the address: anything that is not http or https (data:,
 * blob:, the browser's own pages), the app's own host, this computer, and the hosts in
 * `allow sites`.
 */
export function siteAllowed(address: URL, appHost: string, allow: readonly string[]): boolean {
  if (address.protocol !== 'http:' && address.protocol !== 'https:') return true;
  const host = address.hostname.toLowerCase();
  if (host === appHost.toLowerCase() || isLocalHost(host)) return true;
  return allow.some((entry) => allowedBy(entry.toLowerCase(), host));
}
