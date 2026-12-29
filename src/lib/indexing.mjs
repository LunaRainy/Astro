// Preserve old links only for samples that were previously published.
export const legacySampleIds = ['日志1'];

/** Utility and recovery pages stay reachable, but are excluded from search engines. */
export function isIndexablePath(pathname, base = '/') {
  const prefix = '/' + base.split('/').filter(Boolean).join('/');
  const root = prefix === '/' ? '/' : prefix + '/';
  if (!pathname.startsWith(root)) return false;
  const path = pathname.slice(root.length).replace(/\/+$/, '');
  return (
    ![
      '404',
      '404.html',
      'search',
      'terminal',
      'writing',
      'legacy',
      'projects/embedded-console',
      ...legacySampleIds.map((id) => 'posts/' + encodeURIComponent(id)),
    ].includes(path) && !path.startsWith('legacy/')
  );
}
