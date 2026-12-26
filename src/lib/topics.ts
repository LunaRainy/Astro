import type { CollectionEntry } from 'astro:content';
type Post = CollectionEntry<'posts'>;
type Project = CollectionEntry<'projects'>;

interface TopicPlan {
  id: string;
  title: string;
  summary: string;
  posts: string[];
  projects: string[];
}
export interface Topic extends Omit<TopicPlan, 'posts' | 'projects'> {
  posts: Post[];
  projects: Project[];
}

function orderedEntries<T extends { id: string }>(entries: readonly T[], ids: string[]) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
}

export function buildTopics(
  plans: readonly TopicPlan[],
  posts: readonly Post[],
  projects: readonly Project[],
): Topic[] {
  const published = posts.filter((post) => !post.data.draft);
  return plans
    .map((plan) => ({
      ...plan,
      posts: orderedEntries(published, plan.posts),
      projects: orderedEntries(projects, plan.projects),
    }))
    .filter((topic) => topic.posts.length > 0);
}

// Topic membership wins, then shared tags and category. Keep publication order on ties.
export function relatedReading(post: Post, posts: readonly Post[], topics: readonly Topic[]) {
  const series = topics.filter((topic) => topic.posts.some((entry) => entry.id === post.id));
  const peers = new Set(series.flatMap((topic) => topic.posts.map((item) => item.id)));
  const projects = [
    ...new Map(series.flatMap((topic) => topic.projects).map((p) => [p.id, p])).values(),
  ];
  const related = posts
    .filter((other) => other.id !== post.id && !other.data.draft)
    .map((other) => {
      const tags = new Set(other.data.tags.filter((tag) => post.data.tags.includes(tag)));
      const sameCategory =
        other.data.category === post.data.category && other.data.kind === post.data.kind;
      return {
        other,
        score: (peers.has(other.id) ? 10 : 0) + tags.size * 2 + Number(sameCategory),
      };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((row) => row.other);
  return { series, projects, related };
}
