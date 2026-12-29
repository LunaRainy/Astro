/** Site-relative paths are resolved in one place; external storage URLs pass through. */
export function withBase(path = '', base = import.meta.env?.BASE_URL || '/'): string {
  if (/^(?:https?:|mailto:|tel:)/i.test(path) || path.startsWith('#')) return path;
  const prefix = '/' + base.split('/').filter(Boolean).join('/');
  const normalized = path.replace(/^\/+/, '');
  return `${prefix === '/' ? '' : prefix}/${normalized}`;
}

export const postPath = (id: string) =>
  withBase(`posts/${id.split('/').map(encodeURIComponent).join('/')}/`);
export const topicPostPath = (id: string, topic: string) =>
  postPath(id) + '?topic=' + encodeURIComponent(topic);
export const topicPath = (id: string) => withBase(`topics/${encodeURIComponent(id)}/`);
export const projectPath = (id: string) => withBase(`projects/${encodeURIComponent(id)}/`);
export const taxonomyPath = (kind: 'tags' | 'categories', name: string) =>
  withBase(`${kind}/${encodeURIComponent(name)}/`);
export { formatDate } from './dates.ts';

export function readingMinutes(body = ''): number {
  const plain = body.replace(/```[\s\S]*?```/g, '').replace(/<[^>]+>/g, '');
  return Math.max(1, Math.ceil(plain.length / 450));
}
