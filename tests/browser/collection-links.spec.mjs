import { test, expect } from './fixtures.mjs';
import { site } from '../../src/config/site.ts';
import { homePicks, topics, laborTopicId } from '../../src/config/topics.ts';

const paths = (links) => links.evaluateAll((nodes) => nodes.map((node) => node.pathname));
const published = (ids, rows) =>
  [...new Set(ids)].map((id) => rows.find((row) => row.id === id)?.url).filter(Boolean);

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
});
test('home filters the published mix without affecting editorial choices or paginating', async ({
  page,
  catalog,
}) => {
  await page.goto('/?page=2');
  await expect(page.locator('main [data-pagination]')).toHaveCount(0);
  const choices = page.locator('[data-home-selected] a.post-card-link:visible');
  const selected = await paths(choices);
  const pinned = published(homePicks, catalog.posts).slice(0, 2);
  expect(selected.slice(0, pinned.length)).toEqual(pinned);
  expect(selected.length).toBeLessThanOrEqual(2);
  const visible = page.locator('#latest [data-post-kind]:visible a.post-card-link');
  const recent = await paths(visible);
  expect(recent).toHaveLength(Math.min(6, catalog.posts.length - selected.length));
  expect(new Set([...selected, ...recent]).size).toBe(selected.length + recent.length);
  const byUrl = new Map(catalog.posts.map((row) => [row.url, row.kind]));
  const kinds = [...new Set(recent.map((url) => byUrl.get(url)))];
  expect(kinds).not.toContain(undefined);
  const buttons = page.locator('[data-latest-filters] [data-filter]');
  const filters = kinds.length > 1 ? [...kinds, ''] : [];
  expect(
    await buttons.evaluateAll((nodes) => nodes.map((node) => node.dataset.filter).sort()),
  ).toEqual([...filters].sort());
  for (const kind of filters) {
    const button = page.locator(`[data-filter="${kind}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const matching = recent.filter((url) => !kind || byUrl.get(url) === kind);
    expect(await paths(visible)).toEqual(matching);
    await expect(page.locator('#latest .count')).toHaveText(`${matching.length} 篇`);
    expect(await paths(choices)).toEqual(selected);
  }
});
test('the homepage and profile introduce the same interests and link to published reading', async ({
  page,
  catalog,
}) => {
  await page.goto('/');
  await expect(page.locator('.brand-mark img')).toHaveAttribute('src', '/favicon.png');
  await expect(page.locator('.brand-name')).toHaveCSS('font-family', /Nunito/);
  await expect(page.locator('.library-intro a')).toHaveText('个人博客');
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    'content',
    site.homeDescription,
  );
  const labels = [...site.focus, ...site.interests];
  await expect(page.locator('.profile-topics span')).toHaveText(labels);
  await page.locator('.library-intro a').click();
  await expect(page.locator('article.prose')).toContainText(site.homeTopic);
  await expect(page.locator('.about-interests span')).toHaveText(labels);
  const plan = topics.find((topic) => topic.id === laborTopicId);
  const entries = published(plan.posts, catalog.posts);
  const link = page.locator('main a[href="/topics/' + plan.id + '/"]');
  await expect(link).toHaveCount(entries.length ? 1 : 0);
  if (entries.length) {
    await link.click();
    await expect(page.locator('main h1')).toHaveText(plan.title);
    expect(await paths(page.locator('main ol a'))).toEqual(entries);
  }
});

test('follow an article through its topic to a project and back to the article', async ({
  page,
  catalog,
}) => {
  const topic = topics
    .map((plan) => ({
      path: `/topics/${encodeURIComponent(plan.id)}/`,
      posts: published(plan.posts, catalog.posts),
      projects: published(plan.projects, catalog.projects),
    }))
    .find((row) => row.posts.length && row.projects.length);
  expect(topic, 'A published article–topic–project path must be available').toBeDefined();
  const article = topic.posts[0];
  await page.goto(article);
  await page.locator(`.continue-reading a[href="${topic.path}"]`).click();
  await expect(page.locator('main ol a')).toHaveCount(topic.posts.length);
  expect(await paths(page.locator('main ol a'))).toEqual(topic.posts);
  await page.locator(`.continue-reading a[href="${topic.projects[0]}"]`).click();
  await expect(page.locator('.project-flow')).toBeVisible();
  await page.locator(`.continue-reading a[href="${article}"]`).click();
  await expect(page.locator('#article-content')).toBeVisible();
});
test('code identifiers in the generated search index are discoverable', async ({ page }) => {
  await page.goto('/search/?q=stdio.h');
  await expect(
    page.locator('main [data-search-results] a[href="/posts/start-with-one-question/"]'),
  ).toBeVisible();
});

test('each editorial card stacks full-width metadata, title and summary without a date column', async ({
  page,
}) => {
  await page.goto('/');
  const picks = page.locator('.editor-picks .post-card-link');
  await expect(picks.first()).toBeVisible();
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const pick of await picks.all()) {
      const card = await pick.boundingBox();
      const label = await pick.locator('.pick-label').boundingBox();
      const title = await pick.locator('h3').boundingBox();
      const summary = await pick.locator('p').boundingBox();
      expect(label.width).toBeGreaterThan(card.width * 0.8);
      expect(title.y).toBeGreaterThanOrEqual(label.y + label.height - 1);
      expect(summary.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      expect(summary.width).toBeGreaterThan(card.width * 0.8);
    }
  }
});
