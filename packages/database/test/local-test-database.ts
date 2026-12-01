// Integration fixtures write data and may exercise privileged SQL functions.
// Never accept a remote destination or an environment-variable escape hatch.
// Keep errors value-free: database URLs can contain operator credentials.
export function requireLocalTestDatabase(value: string | undefined): string {
  const refused = () => new Error('Database fixtures require a loopback PostgreSQL URL and a dedicated test database; only schema=public is permitted in its query.');
  if (!value) throw refused();
  let url: URL;
  try { url = new URL(value); } catch { throw refused(); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
      || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      || url.hash) throw refused();
  let name: string;
  try { name = decodeURIComponent(url.pathname.slice(1)); } catch { throw refused(); }
  if (!/^[a-zA-Z0-9_-]+$/.test(name) || !/(?:^|[_-])test(?:$|[_-])/i.test(name)) throw refused();
  // pg accepts ?host=... as an override of the URL authority. Reject all
  // connection overrides rather than validating only URL.hostname.
  for (const [key, parameter] of url.searchParams) {
    if (key !== 'schema' || parameter !== 'public') throw refused();
  }
  return value;
}
