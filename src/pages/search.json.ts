import type { APIRoute } from 'astro';
import { getCollection, render } from 'astro:content';
import { publishedPosts, publishedTopics } from '../lib/content';
import { postPath, projectPath, topicPath, withBase } from '../lib/paths';
import { site } from '../config/site';
import type { SearchEntry } from '../lib/search';
export const GET: APIRoute = async () => {
  const posts = await publishedPosts();
  const projects = await getCollection('projects');
  const rows = await Promise.all(
    posts.map(async (post): Promise<SearchEntry> => {
      const { remarkPluginFrontmatter } = await render(post);
      const body = remarkPluginFrontmatter.searchText;
      if (typeof body !== 'string') throw new Error(`Missing search text for ${post.id}`);
      return {
        id: post.id,
        title: post.data.title,
        description: post.data.description,
        body,
        url: postPath(post.id),
        kind: post.data.kind,
        category: post.data.category,
        tags: post.data.tags,
        date: post.data.publishedAt.toISOString(),
        demo: post.data.demo,
      };
    }),
  );
  rows.push(
    ...(await publishedTopics(posts)).map((topic): SearchEntry => ({
      id: topic.id,
      title: topic.title,
      description: topic.summary,
      body: '',
      url: topicPath(topic.id),
      kind: 'topic',
      category: topic.posts.length + ' 篇',
      tags: topic.aliases ?? [],
      picks: topic.posts.slice(0, 2).map((post) => post.id),
      date: '',
      demo: false,
    })),
    {
      id: 'about',
      title: site.author + ' · 我关心的事',
      description: site.homeTopic,
      body: '',
      url: withBase('about/'),
      kind: 'page',
      category: '关于作者',
      tags: ['关于我', ...site.interests],
      date: '',
      demo: false,
    },
    ...projects.map((project): SearchEntry => ({
      id: project.id,
      title: project.data.name,
      description: project.data.description,
      body: project.data.details.join(' '),
      url: projectPath(project.id),
      kind: 'project',
      category: '项目',
      tags: project.data.stack,
      date: '',
      demo: false,
    })),
  );
  return new Response(JSON.stringify(rows), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
