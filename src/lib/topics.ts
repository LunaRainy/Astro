import type { CollectionEntry } from 'astro:content';
type Post = CollectionEntry<'posts'>;
type Project = CollectionEntry<'projects'>;

interface TopicPlan {
  id: string;
  title: string;
  summary: string;
  question?: string;
  aliases?: string[];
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
  const published = posts.filter((post) => !post.data.draft && !post.data.demo);
  return plans
    .map((plan) => ({
      ...plan,
      posts: orderedEntries(published, plan.posts),
      projects: orderedEntries(projects, plan.projects),
    }))
    .filter((topic) => topic.posts.length > 0);
}

export function selectionTopic(selected: readonly Post[], topics: readonly Topic[]) {
  if (!selected.length) return;
  return topics.find((topic) =>
    selected.every((post) => topic.posts.some((p) => p.id === post.id)),
  );
}

// The topic trail or the chronological footer already covers these destinations.
export function relatedReading(
  post: Post,
  posts: readonly Post[],
  topics: readonly Topic[],
  neighbors: readonly (Post | undefined)[] = [],
) {
  const series = topics.filter((topic) => topic.posts.some((entry) => entry.id === post.id));
  const covered = new Set(
    series.length
      ? series.flatMap((topic) => topic.posts.map((item) => item.id))
      : neighbors.map((item) => item?.id),
  );
  const projects = [
    ...new Map(series.flatMap((topic) => topic.projects).map((p) => [p.id, p])).values(),
  ];
  const related = posts
    .filter(
      (other) =>
        other.id !== post.id && !other.data.draft && !other.data.demo && !covered.has(other.id),
    )
    .map((other) => {
      const tags = new Set(other.data.tags.filter((tag) => post.data.tags.includes(tag)));
      const sameCategory =
        other.data.category === post.data.category && other.data.kind === post.data.kind;
      return {
        other,
        score: tags.size * 2 + Number(sameCategory),
      };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((row) => row.other);
  return { series, projects, related };
}
