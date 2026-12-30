import { topics } from '../config/topics';
import { buildTopics } from './topics';
import { sectionsFor } from '../config/sections';
import { getCollection } from 'astro:content';
import { selectPublishedPosts } from './post-query';
import type { PostKind } from './post-query';

export async function publishedPosts(kind?: PostKind) {
  return selectPublishedPosts(await getCollection('posts'), kind);
}

export async function publishedScores() {
  return (await publishedPosts()).filter((post) => post.data.format === 'score');
}

export async function recentNotes(limit?: number) {
  const notes = (await getCollection('notes', ({ data }) => !data.demo)).sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
  return limit ? notes.slice(0, limit) : notes;
}

export async function siteSections(posts?: Awaited<ReturnType<typeof publishedPosts>>) {
  const [entries, projects, notes] = await Promise.all([
    posts ?? publishedPosts(),
    getCollection('projects'),
    recentNotes(1),
  ]);
  const readingTopics = buildTopics(topics, entries, projects);
  return {
    ...sectionsFor(entries, projects.length, {
      notes: notes.length > 0,
      topics: readingTopics.length > 0,
    }),
    readingTopics,
    projects,
  };
}

export async function publishedTopics(posts?: Awaited<ReturnType<typeof publishedPosts>>) {
  return buildTopics(topics, posts ?? (await publishedPosts()), await getCollection('projects'));
}
