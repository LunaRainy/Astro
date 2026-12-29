import { searchEntries, snippet, highlightParts } from '../lib/search';
import { withBase, topicPostPath } from '../lib/paths';
import { createDialogController } from '../lib/dialog';
import { searchIndex } from '../lib/search-index';
import { registerPageFeature } from '../lib/page-lifecycle';

function highlight(element: HTMLElement, text: string, query: string) {
  for (const part of highlightParts(text, query)) {
    if (part.matched) {
      const mark = document.createElement('mark');
      mark.textContent = part.text;
      element.append(mark);
    } else element.append(document.createTextNode(part.text));
  }
}
let dispose: (() => void) | undefined;
function initSearch() {
  dispose?.();
  const cleanup: (() => void)[] = [];
  document.querySelectorAll<HTMLElement>('[data-search-root]').forEach((root) => {
    const input = root.querySelector<HTMLInputElement>('[data-search-input]')!;
    const kind = root.querySelector<HTMLSelectElement>('[data-search-kind]')!;
    const results = root.querySelector<HTMLElement>('[data-search-results]')!;
    const status = root.querySelector<HTMLElement>('[data-search-status]')!;
    const more = root.querySelector<HTMLButtonElement>('[data-search-more]')!;
    const retry = root.querySelector<HTMLButtonElement>('[data-search-retry]')!;
    const all = root.querySelector<HTMLAnchorElement>('[data-search-all]');
    const suggestions = root.querySelector<HTMLElement>('[data-search-suggestions]');
    const terms: Record<string, string[]> = JSON.parse(
      suggestions?.dataset.searchSuggestions || '{}',
    );
    const suggestionButtons = [
      ...root.querySelectorAll<HTMLButtonElement>('[data-search-suggestion]'),
    ];
    const scopeButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-search-scope]')];
    const scopeControls = root.querySelector<HTMLElement>('[data-search-scopes]')!;
    const kindFallback = root.querySelector<HTMLElement>('[data-search-kind-fallback]')!;
    const conditions = root.querySelector<HTMLElement>('[data-search-conditions]')!;
    const removeQuery = root.querySelector<HTMLButtonElement>('[data-search-remove-query]')!;
    const removeKind = root.querySelector<HTMLButtonElement>('[data-search-remove-kind]')!;
    const queryLabel = root.querySelector<HTMLElement>('[data-search-query-label]')!;
    const kindLabel = root.querySelector<HTMLElement>('[data-search-kind-label]')!;
    const compact = root.dataset.compact === 'true';
    const controller = new AbortController();
    const options = { signal: controller.signal };
    function activate(link: HTMLAnchorElement) {
      for (const item of results.querySelectorAll<HTMLAnchorElement>('a'))
        if (item.dataset.active !== String(item === link))
          item.dataset.active = String(item === link);
    }
    function focusResult(link: HTMLAnchorElement) {
      activate(link);
      link.focus({ preventScroll: true });
      const behavior =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth';
      if (compact && typeof results.scrollBy === 'function') {
        const box = results.getBoundingClientRect(),
          item = link.getBoundingClientRect();
        const delta =
          item.top < box.top + 8
            ? item.top - box.top - 8
            : item.bottom > box.bottom - 8
              ? item.bottom - box.bottom + 8
              : 0;
        if (delta) results.scrollBy({ top: delta, behavior });
      } else link.scrollIntoView?.({ block: 'nearest', behavior });
    }
    results.addEventListener(
      'pointermove',
      (event) => {
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>('a');
        if (link && results.contains(link)) activate(link);
      },
      options,
    );
    results.addEventListener(
      'focusin',
      (event) => {
        const link = [...results.querySelectorAll<HTMLAnchorElement>('a')].find(
          (item) => item === event.target,
        );
        if (link) activate(link);
      },
      options,
    );
    input.addEventListener(
      'focus',
      () => {
        for (const link of results.querySelectorAll<HTMLAnchorElement>('a'))
          link.dataset.active = 'false';
      },
      options,
    );
    const searchScopes = Object.fromEntries(
      scopeButtons.map((button) => [button.dataset.searchScope!, button.dataset.scopeLabel!]),
    );
    let page = 1,
      sequence = 0,
      composing = false;
    if (!compact) {
      const params = new URLSearchParams(location.search);
      input.value = params.get('q')?.slice(0, 120) || '';
      kind.value = Object.hasOwn(searchScopes, params.get('kind') || '')
        ? params.get('kind')!
        : 'all';
    }
    function syncFilters() {
      const query = input.value.trim();
      const selected = kind.value as keyof typeof searchScopes;
      for (const button of scopeButtons)
        button.setAttribute('aria-pressed', String(button.dataset.searchScope === selected));
      if (suggestions) {
        const choices = terms[kind.value] ?? [];
        suggestions.hidden = Boolean(query) || !choices.length;
        if (!suggestions.hidden)
          suggestionButtons.forEach((button, index) => {
            button.hidden = !choices[index];
            button.dataset.searchSuggestion = button.textContent = choices[index] ?? '';
          });
      }
      conditions.hidden = !query && selected === 'all';
      removeQuery.hidden = !query;
      queryLabel.textContent = `关键词：${query}`;
      removeQuery.setAttribute('aria-label', `移除关键词：${query}`);
      removeKind.hidden = selected === 'all';
      kindLabel.textContent = `范围：${searchScopes[selected]}`;
      removeKind.setAttribute('aria-label', `移除范围：${searchScopes[selected]}`);
    }
    async function run() {
      const seq = ++sequence,
        query = input.value.trim();
      syncFilters();
      retry.hidden = true;
      more.hidden = true;
      if (all) all.hidden = true;
      const params = new URLSearchParams();
      if (query) params.set('q', query);
      if (kind.value !== 'all') params.set('kind', kind.value);
      // A quick search must never replace the article's URL or scroll history.
      if (!compact)
        history.replaceState(
          history.state,
          '',
          `${location.pathname}${params.size ? '?' + params : ''}`,
        );
      if (!query) {
        results.replaceChildren();
        status.textContent = '';
        results.setAttribute('aria-busy', 'false');
        return;
      }
      if (!searchIndex.peek()) {
        results.replaceChildren();
        results.setAttribute('aria-busy', 'true');
        status.textContent = '搜索中…';
      }
      try {
        const entries = searchIndex.peek() ?? (await searchIndex.load());
        if (seq !== sequence || controller.signal.aborted) return;
        const found = searchEntries(entries, query, kind.value);
        results.replaceChildren();
        if (page === 1) results.scrollTop = 0;
        for (const row of found.slice(0, compact ? 6 : page * 20)) {
          const article = document.createElement('article');
          article.className = 'search-result';
          const link = document.createElement('a');
          link.href = row.url;
          const meta = document.createElement('p');
          meta.className = 'post-meta';
          const section =
            row.kind === 'topic' && row.tags.includes(query)
              ? '相关专题'
              : searchScopes[row.kind] || row.category;
          meta.textContent = `${section}${row.category === section ? '' : ' · ' + row.category}${row.demo ? ' · 示例' : ''}`;
          const heading = document.createElement('h2');
          highlight(heading, row.title, query);
          const text = document.createElement('p');
          text.className = 'excerpt';
          highlight(text, snippet(row, query), query);
          link.append(meta, heading, text);
          if (row.kind === 'project') {
            const identifier = document.createElement('p');
            identifier.className = 'search-result-id';
            identifier.append(document.createTextNode('ID · '));
            highlight(identifier, row.id, query);
            link.append(identifier);
          }
          article.append(link);
          if (!compact && row.kind === 'topic' && row.title === query && kind.value === 'all') {
            const picks = document.createElement('div');
            picks.className = 'search-topic-picks';
            for (const id of row.picks ?? []) {
              const entry = entries.find(
                (item) => item.id === id && !['project', 'topic', 'page'].includes(item.kind),
              );
              if (!entry || found.includes(entry)) continue;
              const pick = document.createElement('a');
              pick.textContent = entry.title;
              pick.href = topicPostPath(entry.id, row.id);
              picks.append(pick);
            }
            if (picks.childElementCount) {
              const label = document.createElement('p');
              label.textContent = '专题选读';
              picks.prepend(label);
              article.append(picks);
            }
          }
          results.append(article);
        }
        status.textContent = found.length
          ? `找到 ${found.length} 条记录`
          : '没有找到相关内容。换个关键词试试？';
        more.hidden = compact || found.length <= page * 20;
        if (all && found.length) {
          all.hidden = false;
          all.href = `${withBase('search/')}?${params}`;
        }
      } catch (error) {
        if (seq !== sequence || controller.signal.aborted) return;
        results.replaceChildren();
        status.textContent = `${error instanceof Error ? error.message : '搜索未完成'}。请重试，或从归档继续阅读。`;
        retry.hidden = false;
      } finally {
        if (seq === sequence) results.setAttribute('aria-busy', 'false');
      }
    }
    const changed = () => {
      page = 1;
      void run();
    };
    input.addEventListener(
      'input',
      () => {
        if (!composing) changed();
      },
      options,
    );
    input.addEventListener(
      'compositionstart',
      () => {
        composing = true;
        sequence++;
        results.replaceChildren();
        results.setAttribute('aria-busy', 'false');
        more.hidden = true;
        retry.hidden = true;
        if (all) all.hidden = true;
        if (suggestions) suggestions.hidden = true;
        status.textContent = '正在输入…';
      },
      options,
    );
    input.addEventListener(
      'compositionend',
      () => {
        composing = false;
        changed();
      },
      options,
    );
    root.querySelector('form')!.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        if (!composing) changed();
      },
      options,
    );
    kind.addEventListener('change', changed, options);
    scopeButtons.forEach((button) =>
      button.addEventListener(
        'click',
        () => {
          kind.value = button.dataset.searchScope!;
          changed();
        },
        options,
      ),
    );
    removeQuery.addEventListener(
      'click',
      () => {
        input.value = '';
        changed();
        input.focus();
      },
      options,
    );
    removeKind.addEventListener(
      'click',
      () => {
        kind.value = 'all';
        changed();
        scopeButtons.find((button) => button.dataset.searchScope === 'all')?.focus();
      },
      options,
    );
    root.querySelector('[data-search-clear]')!.addEventListener(
      'click',
      () => {
        input.value = '';
        kind.value = 'all';
        changed();
        input.focus();
      },
      options,
    );
    suggestionButtons.forEach((button) =>
      button.addEventListener(
        'click',
        () => {
          input.value = button.dataset.searchSuggestion!;
          changed();
          input.focus();
        },
        options,
      ),
    );
    more.addEventListener(
      'click',
      () => {
        const next = page++ * 20;
        void run().then(() =>
          results.querySelectorAll<HTMLAnchorElement>('.search-result > a')[next]?.focus(),
        );
      },
      options,
    );
    retry.addEventListener('click', changed, options);
    root.addEventListener(
      'keydown',
      (event) => {
        if (composing || event.isComposing || event.keyCode === 229) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const links = [...results.querySelectorAll<HTMLAnchorElement>('a')];
        if (compact && event.target === input && event.key === 'Enter' && links[0]) {
          event.preventDefault();
          (links.find((link) => link.dataset.active === 'true') || links[0]).click();
          return;
        }
        if (event.target === input && event.key === 'ArrowDown' && links[0]) {
          event.preventDefault();
          const selected = links.findIndex((link) => link.dataset.active === 'true');
          focusResult(links[Math.min(selected + 1, links.length - 1)]);
        }
        if (event.target === input && event.key === 'ArrowUp' && links[0]) {
          event.preventDefault();
          const selected = links.findIndex((link) => link.dataset.active === 'true');
          focusResult(links[selected < 0 ? links.length - 1 : Math.max(0, selected - 1)]);
        }
        const at = links.indexOf(event.target as HTMLAnchorElement);
        if (at < 0) return;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          focusResult(links[Math.min(at + 1, links.length - 1)]);
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (at === 0) input.focus();
          else focusResult(links[at - 1]);
        }
        if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          focusResult(event.key === 'Home' ? links[0] : links[links.length - 1]);
        }
      },
      options,
    );
    cleanup.push(() => {
      sequence++;
      controller.abort();
    });
    syncFilters();
    kindFallback.hidden = true;
    scopeControls.hidden = false;
    if (input.value || kind.value !== 'all') void run();
  });
  dispose = () => cleanup.forEach((stop) => stop());
}
function quickDialog() {
  return document.querySelector<HTMLDialogElement>('#quick-search');
}
let modal: ReturnType<typeof createDialogController> | undefined;
function openSearch(trigger?: HTMLElement | null) {
  const active = document.activeElement;
  const source =
    trigger ||
    (active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement
      ? active
      : document.querySelector<HTMLElement>('[data-search-open]'));
  return modal?.open(source);
}
// Intercept before ClientRouter starts a navigation for the fallback search link.
document.addEventListener(
  'click',
  (event) => {
    if (!(event.target instanceof Element)) return;
    const plain =
      event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (event.target.closest('[data-search-open]') && plain) {
      const trigger = event.target.closest<HTMLElement>('[data-search-open]');
      if (openSearch(trigger)) event.preventDefault();
    }
    if (
      event.target.closest('[data-search-close]') ||
      (plain && event.target.closest('#quick-search a'))
    )
      modal?.close();
  },
  { capture: true },
);
document.addEventListener('keydown', (event) => {
  if (event.isComposing || event.altKey) return;
  // Search inputs consume Escape to clear their value before native dialog
  // cancellation. The site's shortcut closes in one press, preserving focus.
  if (event.key === 'Escape' && quickDialog()?.open) {
    event.preventDefault();
    modal?.close();
    return;
  }
  const editable =
    event.target instanceof Element &&
    event.target.closest('input,textarea,select,[contenteditable]');
  const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
  const slash = !editable && !event.ctrlKey && !event.metaKey && event.key === '/';
  if ((!shortcut && !slash) || document.querySelector('dialog[open]:not(#quick-search)')) return;
  if (quickDialog()?.open && shortcut) {
    event.preventDefault();
    modal?.close();
  } else if (openSearch()) event.preventDefault();
});
function init() {
  modal?.destroy();
  const dialog = quickDialog();
  modal = createDialogController(dialog, {
    initialFocus: () => dialog?.querySelector<HTMLInputElement>('[data-search-input]'),
    onOpen: () => {
      const results = dialog?.querySelector<HTMLElement>('[data-search-results]');
      if (results) results.scrollTop = 0;
      // A later query can retry if this speculative request fails.
      void searchIndex.load().catch(() => {});
    },
  });
  initSearch();
  document.querySelectorAll('[data-search-shortcut]').forEach((label) => {
    label.textContent = /Macintosh|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K';
  });
}
registerPageFeature(() => {
  init();
  return () => {
    dispose?.();
    dispose = undefined;
    modal?.destroy();
    modal = undefined;
  };
});
