import { createDialogController } from '../lib/dialog';
import {
  advanceTap,
  reactionFor,
  placementReaction,
  type TapMemory,
} from '../lib/companion-reactions';
import { createCompanionMotion } from './companion-motion';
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
if (element && catalog.length) {
  const root = element;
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
  let placementAnimation: Animation | undefined;
  const full = root.querySelector<HTMLElement>('[data-companion-full]')!;
  const pocket = root.querySelector<HTMLButtonElement>('[data-companion-expand]')!;
  const avatar = root.querySelector<HTMLButtonElement>('[data-companion-greet]')!;
  const bubble = root.querySelector<HTMLElement>('[data-companion-bubble]')!;
  const dialog = root.querySelector<HTMLDialogElement>('dialog')!;
  const quiet = root.querySelector<HTMLInputElement>('[data-companion-quiet]')!;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = createCompanionMotion(
    root,
    root.querySelector<HTMLElement>('[data-companion-figure]')!,
    root.querySelector<HTMLElement>('[data-companion-effects]')!,
  );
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
  let reactionStep = 0;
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
    motion.stop();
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
    placementAnimation?.cancel();
    const from = { ...current };
    state.position = null;
    save();
    position();
    picker.close();
    if (!state.quiet && !reducedMotion.matches && typeof root.animate === 'function')
      placementAnimation = root.animate(
        [
          { transform: `translate(${from.x - current.x}px, ${from.y - current.y}px)` },
          { transform: 'translate(0,0)' },
        ],
        { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' },
      );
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
    document.querySelectorAll<HTMLButtonElement>('[data-companion-show]').forEach((button) => {
      button.hidden = false;
    });
  }
  function greet(kind: 'tap' | 'pet' = 'tap', countTap = true) {
    dismissMessage();
    const item = catalog.find((entry) => entry.id === state.id)!;
    taps = kind === 'tap' && countTap ? advanceTap(taps, performance.now()) : null;
    const plan = reactionFor(item.id, reactionStep++, kind, taps?.count || 1);
    bubble.textContent = plan.line || item.lines[lineIndex++ % item.lines.length];
    bubble.hidden = false;
    motion.play(plan, !state.quiet && !reducedMotion.matches && !document.hidden);
    messageTimer = window.setTimeout(dismissMessage, 4500);
  }
  function respondToPlacement(kind: 'release' | 'reset') {
    dismissMessage();
    const plan = placementReaction(kind);
    bubble.textContent = plan.line || '';
    bubble.hidden = false;
    motion.play(plan, !state.quiet && !reducedMotion.matches && !document.hidden);
    messageTimer = window.setTimeout(dismissMessage, 3200);
  }
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.hasAttribute('data-companion-show')) {
      state.hidden = false;
      state.compact = false;
      save();
      render();
      picker.open(button);
      return;
    }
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
    if (state.quiet) motion.stop();
    save();
    render();
  });
  avatar.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    placementAnimation?.cancel();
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
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      motion.stop();
      placementAnimation?.cancel();
    }
  });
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
    if (document.hidden) placementAnimation?.cancel();
  });
  document.addEventListener('astro:before-swap', () => {
    taps = null;
    dismissMessage();
    endDrag();
    placementAnimation?.cancel();
    expandedOnNarrow = false;
    picker.close(false);
  });
  document.addEventListener('astro:page-load', render);
  render();
}
