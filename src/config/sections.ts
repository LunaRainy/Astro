import type { PostKind } from '../lib/post-query';
import type { SearchEntry } from '../lib/search';

interface Section {
  label: string;
  path: string;
  sidebarIcon?: string;
  home?: boolean;
  kind?: Exclude<SearchEntry['kind'], 'page'>;
  scope?: string;
  score?: boolean;
}

export const postSections = {
  tech: {
    kind: 'tech',
    label: '技术',
    path: 'tech/',
    sidebarIcon: 'code',
    home: true,
    scope: '技术博客',
  },
  life: {
    kind: 'life',
    label: '生活',
    path: 'life/',
    sidebarIcon: 'coffee',
    home: true,
    scope: '生活随笔',
  },
  log: { kind: 'log', label: '日志', path: 'log/', sidebarIcon: 'journal', home: true },
  reading: {
    kind: 'reading',
    label: '阅读笔记',
    path: 'reading/',
    sidebarIcon: 'book',
    home: true,
  },
} as const satisfies Record<PostKind, Section>;

export const scoreSection = { label: '口琴谱', path: 'music/scores/', score: true };
export type Navigation = { label: string; items: Section[] }[];

const groups: Navigation = [
  {
    label: '阅读',
    items: [
      { label: '专题', path: 'topics/', sidebarIcon: 'book', home: true, kind: 'topic' },
      postSections.life,
      postSections.log,
      postSections.tech,
      postSections.reading,
      { label: '随记', path: 'notes/', sidebarIcon: 'pencil' },
      { label: '归档', path: 'archive/', sidebarIcon: 'archive' },
    ],
  },
  { label: '音乐', items: [{ label: '音乐台', path: 'music/', home: true }, scoreSection] },
  {
    label: '小站',
    items: [
      { label: '首页', path: '' },
      { label: '项目', path: 'projects/', kind: 'project', home: true },
      { label: '资源下载', path: 'resources/' },
      { label: '终端', path: 'terminal/' },
      { label: '访问统计', path: 'stats/' },
      { label: '关于', path: 'about/' },
    ],
  },
];

// Keep direct routes reachable, but only offer filters for published content.
export function sectionsFor(
  posts: readonly { data: { kind: PostKind; format: string } }[],
  projectCount: number,
  available = { notes: false, topics: false },
) {
  const kinds = new Set(posts.map((post) => post.data.kind));
  const hasScores = posts.some((post) => post.data.format === 'score');
  const navigation = groups.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (item.score) return hasScores;
      if (item.path === 'notes/') return available.notes;
      if (item.kind === 'topic') return available.topics;
      if (item.kind === 'project') return projectCount > 0;
      return !item.kind || kinds.has(item.kind);
    }),
  }));
  const items = navigation.flatMap((group) => group.items);
  const scopes: Record<string, string> = { all: '所有内容' };
  for (const item of items) if (item.kind) scopes[item.kind] = item.scope || item.label;
  return {
    navigation,
    home: items.filter((item) => item.home),
    sidebar: items.filter((item) => item.sidebarIcon),
    scopes,
  };
}
