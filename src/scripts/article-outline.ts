import { createDialogController } from '../lib/dialog';

/** Reuse the server-rendered links. Without JS the inline details stays in normal flow. */
export function mountOutline(article: HTMLElement, signal: AbortSignal) {
  const fallback = article.querySelector<HTMLDetailsElement>('.mobile-toc');
  const nav = fallback?.querySelector<HTMLElement>('nav');
  const stack = document.querySelector<HTMLElement>('.sidebar-left .sidebar-stack');
  const tools = document.querySelector<HTMLElement>('.header-tools');
  const dialog = document.querySelector<HTMLDialogElement>('#chapter-dialog');
  const trigger = document.querySelector<HTMLButtonElement>('[data-open-outline]');
  const switcher = document.querySelector<HTMLElement>('[data-rail-switch]');
  if (!fallback || !nav || !stack || !tools || !dialog || !trigger || !switcher) return;
  const options = { signal };
  // Match the article sidebar in layout.css, independently of the site index.
  const compact = matchMedia('(max-width: 63.999rem)');
  const site = [...stack.querySelectorAll<HTMLElement>('.sidebar-card')];
  const buttons = [...switcher.querySelectorAll('button')];
  let showOutline = true;
  const follow = () => {
    const link = nav.querySelector<HTMLElement>('[aria-current]');
    if (!link || !nav.clientHeight) return;
    const box = nav.getBoundingClientRect();
    const row = link.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom)
      nav.scrollTop += row.top - box.top - box.height / 3;
  };
  const modal = createDialogController(dialog, {
    onOpen: follow,
    initialFocus: () => nav.querySelector<HTMLElement>('[aria-current]') || nav.querySelector('a'),
  });
  const render = () => {
    modal.close(false);
    const mobile = compact.matches;
    const inline = mobile && !modal.supported;
    trigger.hidden = !mobile || inline;
    fallback.hidden = !inline;
    switcher.hidden = mobile;
    for (const card of site) card.hidden = !mobile && showOutline;
    for (const button of buttons)
      button.setAttribute(
        'aria-pressed',
        String((button.dataset.view === 'outline') === showOutline),
      );
    nav.hidden = !mobile && !showOutline;
    (inline ? fallback : mobile ? dialog : stack).append(nav);
    follow();
  };
  stack.prepend(switcher);
  tools.prepend(trigger);
  for (const button of buttons)
    button.addEventListener(
      'click',
      () => {
        showOutline = button.dataset.view === 'outline';
        render();
      },
      options,
    );
  compact.addEventListener('change', render, options);
  trigger.addEventListener('click', () => modal.open(trigger), options);
  dialog.querySelector('button')!.addEventListener('click', () => modal.close(), options);
  nav.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-toc-link]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      fallback.open = false;
      modal.close(false);
      const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    },
    options,
  );
  signal.addEventListener(
    'abort',
    () => {
      modal.destroy();
      trigger.hidden = switcher.hidden = true;
      fallback.hidden = nav.hidden = false;
      fallback.append(nav);
      dialog.before(trigger, switcher);
      for (const card of site) card.hidden = false;
    },
    { once: true },
  );
  render();
  return follow;
}
