import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { setupPagination } from './pagination';

function mountFeeds(root: Document = document, href = location.href) {
  for (const feed of root.querySelectorAll<HTMLElement>('[data-post-feed]')) {
    const cards = [...feed.children].filter(
      (card): card is HTMLElement => card instanceof HTMLElement,
    );
    if (feed.dataset.pageSize) setupPagination(feed, cards, href);
  }
}
// Filter incoming pages before Astro restores the saved history scroll position.
document.addEventListener('astro:before-swap', (event) => {
  const { newDocument, to } = event as TransitionBeforeSwapEvent;
  mountFeeds(newDocument, to.href);
});
mountFeeds();
