/**
 * Whether a release on GitHub is newer than the running app. electron-updater hands back the latest release whatever
 * its number, and GitHub's "latest" can lag a minute behind a publish: compared as "different", an app that had just
 * updated was offered the release before it.
 */
export function isNewerVersion(next, current) {
  const parts = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const a = parts(next), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length, 3); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}
