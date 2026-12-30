import { test, expect } from './fixtures.mjs';
import { site } from '../../src/config/site.ts';
import { homePicks, homeReadingTags, topics, laborTopicId } from '../../src/config/topics.ts';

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

test('the homepage introduces one topic and keeps minutes separate on narrow screens', async ({
  page,
  catalog,
}) => {
  await page.goto('/');
  const picks = page.locator('.editor-picks .post-card-link');
  await expect(picks.first()).toBeVisible();
  const selected = await paths(picks);
  const tags = homeReadingTags.filter((tag) => catalog.posts.some((row) => row.tags.includes(tag)));
  expect(await paths(page.locator('.home-links a[href^="/tags/"]'))).toEqual(
    tags.map((tag) => '/tags/' + encodeURIComponent(tag) + '/'),
  );
  const topic = topics.find((plan) => {
    const urls = published(plan.posts, catalog.posts);
    return selected.every((url) => urls.includes(url));
  });
  if (topic) {
    const heading = page.locator('#selected-heading');
    await expect(heading).toContainText(topic.title);
    await expect(heading.locator('a')).toHaveAttribute('href', '/topics/' + topic.id + '/');
    await expect(heading.locator('.count')).toHaveText(
      published(topic.posts, catalog.posts).length + ' 篇',
    );
    await expect(page.locator('[data-home-selected] .text-link')).toHaveAttribute(
      'href',
      '/topics/' + topic.id + '/',
    );
    if (topic.question) await expect(page.locator('.pick-question')).toHaveText(topic.question);
  }
  for (const width of [320, 390, 768, 879, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const pick of await picks.all()) {
      const card = await pick.boundingBox();
      const number = await pick.locator('.pick-number').boundingBox();
      const title = await pick.locator('h3').boundingBox();
      const time = await pick.locator('small').boundingBox();
      expect(number.x + number.width).toBeLessThan(title.x);
      expect(title.x + title.width).toBeLessThan(time.x);
      expect(time.x + time.width).toBeLessThanOrEqual(card.x + card.width + 1);
      expect(title.y + title.height).toBeLessThanOrEqual(card.y + card.height);
      expect(
        await pick.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('topics are searchable by title and interest without inflating the article results', async ({
  page,
  catalog,
}) => {
  const results = page.locator('main .search-result > a');
  for (const topic of catalog.topics) {
    await page.goto('/search/?q=' + encodeURIComponent(topic.title));
    await expect(results.first()).toHaveAttribute('href', topic.url);
    const hits = await paths(results);
    const picks = published(topic.picks, catalog.posts).filter((url) => !hits.includes(url));
    const links = page.locator('main .search-topic-picks a');
    expect(await paths(links)).toEqual(picks);
    expect(
      await links.evaluateAll((nodes) =>
        nodes.map((a) => new URL(a.href).searchParams.get('topic')),
      ),
    ).toEqual(picks.map(() => topic.id));
  }
  const topic = catalog.topics.find((row) => row.id === laborTopicId);
  if (!topic) return;
  await page.goto('/search/?q=' + encodeURIComponent('劳动者权益调查'));
  await expect(results.first()).toHaveAttribute('href', topic.url);
  await expect(page.locator('main .search-result > a[href="/about/"]')).toBeVisible();
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const input = page.locator('#quick-search [data-search-input]');
  const suggestions = page.locator('#quick-search [data-search-suggestion]:visible');
  await expect(suggestions.first()).toHaveText(topic.title);
  await page.locator('#quick-search [data-search-scope="topic"]').click();
  await expect(suggestions).toHaveText(catalog.topics.slice(0, 5).map((item) => item.title));
  await suggestions.first().click();
  await expect(input).toHaveValue(topic.title);
  await expect(page.locator('#quick-search .search-result > a').first()).toHaveAttribute(
    'href',
    topic.url,
  );
  await input.press('Enter');
  await expect(page.locator('main h1')).toHaveText(topic.title);
});

test('each topic preserves the chosen path even through shared articles and ends at the directory', async ({
  page,
  catalog,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const topic of catalog.topics) {
    const plan = topics.find((row) => row.id === topic.id);
    const urls = published(plan.posts, catalog.posts);
    await page.goto(topic.url);
    await page.locator('main ol a').first().click();
    for (const [index, url] of urls.entries()) {
      await expect(page).toHaveURL(
        (current) => current.pathname === url && current.searchParams.get('topic') === topic.id,
      );
      const current = page.locator('[data-topic-trail] [data-current]');
      await expect(current).toHaveAttribute('data-topic', topic.id);
      await expect(current.locator('.position')).toContainText(
        '第 ' + (index + 1) + ' / ' + urls.length + ' 篇',
      );
      await expect(page.locator('.article-neighbors')).toHaveCount(0);
      const related = await paths(page.locator('nav[aria-label="延伸阅读"] a'));
      expect(related.filter((path) => urls.includes(path))).toEqual([]);
      if (urls[index + 1]) {
        const next = current.locator('.next-entry');
        expect(await paths(next)).toEqual([urls[index + 1]]);
        await next.click();
      } else {
        await expect(page.locator('.next-entry:visible')).toHaveCount(0);
        await expect(current.locator('.series-end a')).toHaveAttribute('href', '/topics/');
      }
    }
  }
});

test('Chinese titles keep their text and prefer the subtitle boundary on narrow screens', async ({
  page,
  catalog,
}) => {
  const topic = catalog.topics.find((row) => row.id === laborTopicId);
  if (!topic) return;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(topic.url);
  await page.evaluate(() => document.fonts.ready);
  for (const link of await page.locator('main ol a').all()) {
    const [url] = await paths(link);
    const title = catalog.posts.find((post) => post.url === url).title;
    const heading = link.locator('h2');
    expect((await heading.textContent()).trim()).toBe(title);
    if (!title.includes('：') || title.startsWith('：') || title.endsWith('：')) continue;
    const metrics = await heading.evaluate((el) => {
      const split = el.querySelector('wbr');
      const before = document.createRange();
      before.selectNodeContents(el);
      before.setEndBefore(split);
      const after = document.createRange();
      after.selectNodeContents(el);
      after.setStartAfter(split);
      const ranges = [before, after];
      const heights = ranges.map((range) => range.getBoundingClientRect().height);
      const width = el.getBoundingClientRect().width;
      // Measure against the actual font, not the number of Chinese characters.
      el.style.whiteSpace = 'nowrap';
      const natural = ranges.map((range) => range.getBoundingClientRect());
      el.style.removeProperty('white-space');
      return {
        fits: natural.every((box) => box.width <= width),
        heights,
        single: natural.map((box) => box.height),
      };
    });
    if (metrics.fits) expect(metrics.heights).toEqual(metrics.single);
  }
  await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1);
});

test('research sources have accessible two-way footnotes and optional context', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/posts/history-memory-and-social-progress-revised/');
  await page.locator('.research-note summary').click();
  await expect(page.locator('.research-note dl')).toContainText('资料来源');
  const ref = page.locator('[data-footnote-ref]').first();
  const id = await ref.getAttribute('id');
  const href = await ref.getAttribute('href');
  await ref.click();
  await expect(page).toHaveURL((url) => url.hash === href);
  const back = page.locator(href + ' [data-footnote-backref]').first();
  await expect(back).toHaveAccessibleName(/返回正文注释/);
  await expect(back).toHaveText('返回正文');
  expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(32);
  await back.click();
  await expect(page).toHaveURL((url) => url.hash === '#' + id);
  await expect(ref).toBeInViewport();
  await page.goto('/posts/start-with-one-question/');
  await expect(page.locator('.research-note')).toHaveCount(0);
});

test('retired sample remains reachable but is absent from discovery surfaces', async ({
  page,
  catalog,
}) => {
  const path = '/posts/' + encodeURIComponent('日志1') + '/';
  expect(catalog.posts.map((row) => row.url)).not.toContain(path);
  const response = await page.goto(path);
  expect(response.ok()).toBe(true);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await page.goto('/archive/');
  expect(await paths(page.locator('main a'))).not.toContain(path);
});
