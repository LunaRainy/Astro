import { test, expect } from './fixtures.mjs';

const errors = new WeakMap();
test.beforeEach(async ({ context, page }) => {
  errors.set(page, []);
  page.on('pageerror', (error) => errors.get(page).push(error.message));
  await context.route('**/*', (route) =>
    ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
  await page.goto('/terminal/');
  await expect(page.locator('[data-terminal-form]')).toBeVisible();
});
test.afterEach(async ({ page }) => expect(errors.get(page), 'Unhandled page errors').toEqual([]));
async function run(page, command) {
  const input = page.locator('[data-terminal-input]');
  await input.fill(command);
  await input.press('Enter');
  await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
  return page.locator('.terminal-output .terminal-block').last();
}

test('learning controls fill without executing and check real results before advancing', async ({
  page,
}, info) => {
  const input = page.locator('[data-terminal-input]');
  await page.locator('[data-terminal-learning] > summary').click();
  await expect(page.locator('[data-terminal-topic]')).toHaveCount(7);
  await page.locator('[data-terminal-topic="files"]').click();
  await expect(page.locator('[data-terminal-lesson-progress]')).toHaveText('路径与文件 · 1 / 4');
  await page.getByRole('button', { name: '检查结果', exact: true }).click();
  await expect(page.locator('.terminal-block').last()).toContainText('还没达到');
  const count = await page.locator('.terminal-output .terminal-block').count();
  await page.locator('[data-terminal-lesson-fill]').click();
  await expect(input).toHaveValue('cd ~; pwd');
  await expect(input).toBeFocused();
  await expect(page.locator('.terminal-output .terminal-block')).toHaveCount(count);
  await input.press('Enter');
  await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: '检查结果', exact: true }).click();
  await expect(page.locator('.terminal-block').last()).toContainText('检查通过');
  await expect(page.locator('[data-terminal-lesson-progress]')).toContainText('1 / 4');
  await page.getByRole('button', { name: '下一步 →', exact: true }).click();
  await expect(page.locator('[data-terminal-lesson-progress]')).toContainText('2 / 4');
  await page.locator('[data-terminal-learning] > summary').click();
  await run(page, 'ls');
  await expect(page.locator('[data-terminal-learning]')).not.toHaveAttribute('open', '');
  await page.locator('[data-terminal-learning] > summary').click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('terminal-desktop.png'), fullPage: true });
});

test('permissions course handles expected failures and restores a usable directory', async ({
  page,
}) => {
  await run(page, 'learn permissions');
  for (let step = 0; step < 6; step++) {
    const command = await page.locator('[data-terminal-lesson-command]').textContent();
    await run(page, command);
    await page.getByRole('button', { name: '下一步 →', exact: true }).click();
    await expect(page.locator('.terminal-block').last()).toContainText('检查通过');
  }
  await expect(page.locator('[data-terminal-lesson-goal]')).toHaveText('这一组已完成');
  await expect(page.locator('[data-terminal-lesson-fill]')).toBeHidden();
  await expect(await run(page, 'pwd')).toContainText('/home/guest');
});

test('run button accepts pointer input alongside the persistent player', async ({ page }) => {
  await run(page, 'learn files');
  const input = page.locator('[data-terminal-input]');
  await input.fill('pwd');
  await page.getByRole('button', { name: '执行命令', exact: true }).click();
  await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.terminal-block').last()).toContainText('/home/guest');
});

test('manual shortcut opens a complete command and lesson feedback explains the next action', async ({
  page,
}, info) => {
  const manual = page.locator('[data-terminal-manual]');
  await manual.click();
  await expect(page.locator('.terminal-block').last()).toContainText('文件');
  await expect(page.locator('[data-terminal-exit]')).toBeHidden();
  await run(page, 'learn permissions');
  await expect(manual).toHaveText('ls 手册');
  await manual.click();
  await expect(page.locator('.terminal-block').last()).toContainText('ls [-alhd1Fi]');
  await expect(page.locator('[data-terminal-exit]')).toBeHidden();
  await page.getByRole('button', { name: '检查结果', exact: true }).click();
  await expect(page.locator('[data-terminal-lesson-feedback]')).toContainText('尚未达到目标');
  const input = page.locator('[data-terminal-input]');
  await input.fill('man ch');
  await input.press('Tab');
  await expect(input).toHaveValue('man chmod');
  await input.press('Enter');
  await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
  const before = await page.locator('.terminal-output .terminal-block').count();
  await page.locator('[data-terminal-lesson-fill]').click();
  await expect(input).toHaveValue('ls -li ~/labs/permissions/note.txt');
  await expect(page.locator('[data-terminal-lesson-feedback]')).toContainText('命令已填入');
  await expect(page.locator('.terminal-output .terminal-block')).toHaveCount(before);
  await input.press('Enter');
  await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: '检查结果', exact: true }).click();
  await expect(page.locator('[data-terminal-lesson-feedback]')).toContainText('检查通过');
  await page.getByRole('button', { name: '下一步 →', exact: true }).click();
  await expect(manual).toHaveText('chmod 手册');
  await manual.click();
  await expect(page.locator('.terminal-block').last()).toContainText('chmod 600 note.txt');
  await page.getByRole('button', { name: '练习目录', exact: true }).click();
  await expect(page.locator('[data-terminal-topics-menu]')).toHaveAttribute('open', '');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('terminal-guidance.png'), fullPage: true });
});

test('process signals update proc and descriptors while workspace modes survive refresh', async ({
  page,
}) => {
  await run(page, 'lab start logger');
  await expect(await run(page, 'kill -STOP $LASTPID; cat /proc/$LASTPID/status')).toContainText(
    'T (stopped)',
  );
  await expect(
    await run(page, 'kill -CONT $LASTPID; ps -p $LASTPID -o pid,stat,comm'),
  ).toContainText('S logger');
  await expect(await run(page, 'kill $LASTPID; ps -p $LASTPID')).not.toContainText('logger');
  await run(page, 'echo retained > private; chmod 600 private; ln -s private pointer');
  await page.reload();
  await expect(page.locator('[data-terminal-form]')).toBeVisible();
  await expect(await run(page, 'cat pointer; ls -l private')).toContainText('retained');
  await expect(page.locator('.terminal-block').last()).toContainText('-rw-------');
  await expect(await run(page, 'ps -ef')).not.toContainText('logger');
  await run(page, "explain 'cat missing > untouched 2>&1'");
  await expect(await run(page, 'test -e untouched; echo $?')).toContainText('1');
});

for (const width of [320, 360])
  test(`learning mobile ${width} supports keyboard and reduced motion`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await run(page, 'learn bytes');
    await page.locator('[data-terminal-lesson-fill]').click();
    const input = page.locator('[data-terminal-input]');
    await input.press('Enter');
    await expect(page.locator('[data-terminal-form]')).toHaveAttribute('aria-busy', 'false');
    await input.press('ArrowUp');
    await expect(input).toHaveValue(/pair\.bin/);
    await input.fill('');
    await input.press('Tab');
    await expect(page.getByRole('button', { name: '执行命令', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '下一步 →', exact: true }).click();
    await expect(page.locator('[data-terminal-lesson-goal]')).toContainText('十六进制');
    await expect(await run(page, "printf '雨' | xxd -g 1")).toContainText('e9 9b a8');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    const targets = await page
      .locator('.terminal-learning :is(button,summary)')
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getBoundingClientRect().height > 0)
          .map((node) => ({
            height: node.getBoundingClientRect().height,
            label: node.textContent.trim(),
          })),
      );
    for (const target of targets) expect(target.height, target.label).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: info.outputPath(`terminal-mobile-${width}.png`),
      fullPage: true,
    });
  });

test('summer reveals the original score without autoplay or navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const postcard = await run(page, 'summer');
  const signature = postcard.locator('p').filter({ hasText: '红叶清雨' });
  await expect(signature).toBeVisible();
  expect(
    await signature.evaluate(
      (node) => node.offsetHeight <= parseFloat(getComputedStyle(node).lineHeight) + 1,
    ),
  ).toBe(true);
  await expect(await run(page, 'summer score | head -n 1')).toContainText('333~ 2323 #4~2~');
  expect(await page.locator('audio').evaluate((el) => el.paused)).toBe(true);
  await expect(page).toHaveURL(/\/terminal\/$/);
});
