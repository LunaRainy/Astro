import { getPaginationItems } from '../lib/pagination';

export function setupPagination(feed: HTMLElement, cards: HTMLElement[], href: string) {
  const nav = feed.nextElementSibling;
  if (!(nav instanceof HTMLElement)) return;
  const pageSize = Number(feed.dataset.pageSize) || 5;
  const total = Math.ceil(cards.length / pageSize);
  if (total <= 1) {
    cards.forEach((card) => {
      card.hidden = false;
    });
    nav.hidden = true;
    return;
  }
  const url = new URL(href);
  url.hash = '';
  const page = Math.max(1, Math.min(total, parseInt(url.searchParams.get('page') || '1', 10) || 1));
  cards.forEach((card, index) => {
    card.hidden = index < (page - 1) * pageSize || index >= page * pageSize;
  });
  function setTarget(node: HTMLAnchorElement, target: number) {
    const enabled = target >= 1 && target <= total;
    node.setAttribute('aria-disabled', String(!enabled));
    if (enabled) {
      url.searchParams.set('page', String(target));
      node.href = url.href;
    } else node.removeAttribute('href');
  }
  function setArrow(node: Element, target: number) {
    const enabled = target >= 1 && target <= total;
    const control = document.createElement(enabled ? 'a' : 'button');
    control.className = node.className;
    control.textContent = node.textContent;
    control.setAttribute('aria-label', node.getAttribute('aria-label') || '');
    control.setAttribute('aria-disabled', String(!enabled));
    if (enabled) setTarget(control as HTMLAnchorElement, target);
    else {
      const button = control as HTMLButtonElement;
      button.type = 'button';
      button.disabled = true;
    }
    node.replaceWith(control);
  }
  const [previous, group, next] = nav.children;
  setArrow(previous, page - 1);
  setArrow(next, page + 1);
  group.replaceChildren();
  for (const item of getPaginationItems(page, total)) {
    const node = document.createElement(item === 'ellipsis' ? 'span' : 'a');
    node.textContent = item === 'ellipsis' ? '…' : String(item);
    node.className = item === 'ellipsis' ? 'pagination-gap' : 'pagination-page';
    if (typeof item === 'number') {
      if (item === page) node.setAttribute('aria-current', 'page');
      setTarget(node as HTMLAnchorElement, item);
    }
    group.append(node);
  }
  nav.hidden = false;
}
