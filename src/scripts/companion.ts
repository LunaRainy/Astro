import { createDialogController } from '../lib/dialog';
import { advanceTap, type TapMemory } from '../lib/companion-reactions';
import {
  parseCompanions,
  parseCompanionPreference,
  placeCompanion,
  normalizePosition,
  type Point,
} from '../lib/companion-state';

const element = document.querySelector<HTMLElement>('[data-companion-root]');
const catalog = parseCompanions(
  element?.querySelector('[data-companion-catalog]')?.textContent || '[]',
);
function setupCompanion(root: HTMLElement) {
  const key = `shijian:${document.body.dataset.base || '/'}:companion-v1`;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(key);
    localStorage.removeItem(`${key}:live2d`);
  } catch {
    /* Optional persistence. */
  }
  const narrow = matchMedia('(max-width: 40rem)');
  const state = parseCompanionPreference(stored, catalog, narrow.matches);
  let expandedOnNarrow = false;
  const full = root.querySelector<HTMLElement>('[data-companion-full]')!;
  const pocket = root.querySelector<HTMLButtonElement>('[data-companion-expand]')!;
  const avatar = root.querySelector<HTMLButtonElement>('[data-companion-greet]')!;
  const bubble = root.querySelector<HTMLElement>('[data-companion-bubble]')!;
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!;
  const quiet = root.querySelector<HTMLInputElement>('[data-companion-quiet]')!;
  const picker = createDialogController(dialog, {
    initialFocus: () => dialog.querySelector<HTMLInputElement>('[data-companion-quiet]'),
  });
  let messageTimer = 0;
  let holdTimer = 0;
  let frame = 0;
  let current: Point = { x: 16, y: 16 };
  let drag: { id: number; start: Point; origin: Point; moved: boolean; held: boolean } | null =
    null;
  let suppressClick = false;
  let lineIndex = 0;
  let taps: TapMemory | null = null;

  const viewport = () => ({ width: document.documentElement.clientWidth, height: innerHeight });
  const size = () => ({ width: root.offsetWidth, height: root.offsetHeight });
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      /* Session still works. */
    }
  }
  function dismissMessage() {
    clearTimeout(messageTimer);
    clearTimeout(holdTimer);
    bubble.hidden = true;
    bubble.textContent = '';
  }
  function position(desired?: Point) {
    frame = 0;
    if (root.hidden) return;
    const bounds = size();
    const view = viewport();
    const player = document
      .querySelector<HTMLElement>(
        '.player-root:not([hidden]) [data-player-panel]:not([hidden]), .player-root:not([hidden]) [data-player-capsule]:not([hidden])',
      )
      ?.getBoundingClientRect();
    const target =
      desired ||
      (state.position
        ? {
            x: state.position.x * (view.width - bounds.width),
            y: state.position.y * (view.height - bounds.height),
          }
        : { x: 16, y: view.height - bounds.height - 16 });
    current = placeCompanion(
      target,
      bounds,
      view,
      player && {
        x: player.left,
        y: player.top,
        width: player.width,
        height: player.height,
      },
    );
    root.style.left = `${current.x}px`;
    root.style.top = `${current.y}px`;
    root.dataset.right = String(current.x > view.width / 2);
    root.dataset.bubbleBelow = String(current.y < 112);
  }
  function schedulePosition() {
    if (!frame && !drag) frame = requestAnimationFrame(() => position());
  }
  function resetPosition() {
    state.position = null;
    save();
    position();
    picker.close();
    respondToPlacement('reset');
  }
  function render() {
    const item = catalog.find((entry) => entry.id === state.id)!;
    root.hidden = state.hidden;
    root.dataset.quiet = String(state.quiet);
    const compact = state.compact || (narrow.matches && !expandedOnNarrow);
    root.dataset.compact = String(compact);
    full.hidden = compact;
    full.inert = compact;
    pocket.hidden = !compact;
    avatar.setAttribute('aria-label', `和${item.name}互动`);
    root.querySelector('[data-companion-pet]')?.setAttribute('aria-label', `摸摸${item.name}的头`);
    pocket.setAttribute('aria-label', `展开小伙伴：${item.name}`);
    const image = root.querySelector<HTMLImageElement>('[data-companion-image]');
    if (image) {
      if (image.getAttribute('src') !== item.image) image.src = item.image;
      image.alt = item.name;
    }
    root.style.setProperty('--companion-art', `url(${JSON.stringify(item.image)})`);
    quiet.checked = state.quiet;
    position();
  }
  function greet(kind: 'tap' | 'pet' = 'tap', countTap = true) {
    dismissMessage();
    const item = catalog.find((entry) => entry.id === state.id)!;
    taps = kind === 'tap' && countTap ? advanceTap(taps, performance.now()) : null;
    if (kind === 'pet') {
      bubble.textContent = '摸头也不会让我变得更高性能……不过，再一下也可以。';
    } else if (taps && taps.count % 3 === 0) {
      bubble.textContent = '连续呼叫三次！哼哼，高性能的我当然都收到了。';
    } else {
      bubble.textContent = item.lines[lineIndex++ % item.lines.length];
    }
    bubble.hidden = false;
    messageTimer = window.setTimeout(dismissMessage, 4500);
  }
  function respondToPlacement(kind: 'release' | 'reset') {
    dismissMessage();
    bubble.textContent =
      kind === 'release'
        ? '着陆成功！这种程度的平衡，当然难不倒我。'
        : '回到原位了。高性能的导航可不会迷路！';
    bubble.hidden = false;
    messageTimer = window.setTimeout(dismissMessage, 3200);
  }
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (!root.contains(button)) return;
    if (button === avatar) {
      if (!suppressClick || event.detail === 0) greet();
      suppressClick = false;
    } else if (button.hasAttribute('data-companion-pet')) greet('pet');
    else if (button.hasAttribute('data-companion-picker')) picker.open(button);
    else if (button.hasAttribute('data-companion-close')) picker.close();
    else if (button.hasAttribute('data-companion-compact')) {
      dismissMessage();
      state.compact = true;
      save();
      render();
      pocket.focus({ preventScroll: true });
    } else if (button === pocket) {
      expandedOnNarrow = true;
      state.compact = false;
      save();
      render();
      avatar.focus({ preventScroll: true });
    } else if (button.hasAttribute('data-companion-reset')) resetPosition();
    else if (button.hasAttribute('data-companion-hide')) {
      dismissMessage();
      picker.close(false);
      state.hidden = true;
      save();
      render();
      document
        .querySelector<HTMLButtonElement>('[data-companion-show]')
        ?.focus({ preventScroll: true });
    }
  });
  quiet.addEventListener('change', () => {
    state.quiet = quiet.checked;
    save();
    render();
  });
  avatar.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    drag = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: current,
      moved: false,
      held: false,
    };
    avatar.setPointerCapture(event.pointerId);
    holdTimer = window.setTimeout(() => {
      if (drag && !drag.moved) {
        drag.held = true;
        greet('pet');
      }
    }, 550);
  });
  avatar.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.start.x,
      dy = event.clientY - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    taps = null;
    dismissMessage();
    root.classList.add('is-dragging');
    position({ x: drag.origin.x + dx, y: drag.origin.y + dy });
  });
  function endDrag(event?: PointerEvent) {
    if (!drag) return;
    clearTimeout(holdTimer);
    suppressClick = drag.moved || drag.held;
    const moved = drag.moved;
    if (moved) {
      state.position = normalizePosition(current, size(), viewport());
      save();
    }
    drag = null;
    root.classList.remove('is-dragging');
    schedulePosition();
    if (moved && event?.type === 'pointerup') respondToPlacement('release');
  }
  avatar.addEventListener('pointerup', endDrag);
  avatar.addEventListener('pointercancel', endDrag);
  avatar.addEventListener('lostpointercapture', endDrag);
  avatar.addEventListener('contextmenu', (event) => event.preventDefault());
  narrow.addEventListener('change', () => {
    expandedOnNarrow = false;
    dismissMessage();
    render();
  });
  avatar.addEventListener('keydown', (event) => {
    if (event.key === 'Home') {
      event.preventDefault();
      resetPosition();
      return;
    }
    const steps: Record<string, Point> = {
      ArrowLeft: { x: -20, y: 0 },
      ArrowRight: { x: 20, y: 0 },
      ArrowUp: { x: 0, y: -20 },
      ArrowDown: { x: 0, y: 20 },
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    dismissMessage();
    position({ x: current.x + step.x, y: current.y + step.y });
    state.position = normalizePosition(current, size(), viewport());
    save();
  });
  const observer = new ResizeObserver(schedulePosition);
  observer.observe(root);
  document
    .querySelectorAll<HTMLElement>('[data-player-panel], [data-player-capsule]')
    .forEach((panel) => observer.observe(panel));
  addEventListener('resize', schedulePosition, { passive: true });
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('is-away', document.hidden);
    if (document.hidden) dismissMessage();
  });
  document.addEventListener('astro:before-swap', () => {
    taps = null;
    dismissMessage();
    endDrag();
    expandedOnNarrow = false;
    picker.close(false);
  });
  document.addEventListener('astro:page-load', render);
  render();
  return (button: HTMLButtonElement) => {
    state.hidden = false;
    state.compact = false;
    save();
    render();
    picker.open(button);
  };
}

export const showCompanion = element && catalog.length ? setupCompanion(element) : undefined;
