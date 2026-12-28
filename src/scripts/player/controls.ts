import type { Playback } from './engine';
import type { PlayerView } from './view';

// Bind once to the document; page-local controls are replaced on Astro navigations.
export function bindPlayerControls(player: Playback, view: PlayerView) {
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const el = event.target.closest<HTMLElement>('button');
    if (!el) return;
    if (el.matches('[data-player-toggle]')) player.toggle();
    if (el.matches('[data-player-next]')) player.next();
    if (el.matches('[data-player-prev]')) player.previous();
    if (el.matches('[data-player-mute]')) player.toggleMute();
    if (el.matches('[data-player-minimize]')) view.setMinimized(true);
    if (el.matches('[data-player-restore]')) view.setMinimized(false);
    if (el.matches('[data-mini-expand]')) {
      view.toggleExpanded();
      player.render();
    }
    if (el.matches('[data-queue-open]') && view.openQueue(el)) player.render();
    if (el.matches('[data-queue-close]')) view.closeQueue();
    if (el.dataset.playTrack) player.select(el.dataset.playTrack);
  });

  function seek(input: HTMLInputElement, commit: boolean) {
    const clock = player.clock();
    if (!Number.isFinite(clock.duration)) return;
    const position = (Number(input.value) / 1000) * clock.duration;
    if (!commit && view.previewSeek(input, position, clock)) return;
    view.resetSeek();
    player.seek(position);
    if (commit) player.remember();
  }
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.matches('[data-player-seek]')) seek(el, false);
    if (el.matches('[data-player-volume]')) player.setVolume(Number(el.value));
  });
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el instanceof HTMLSelectElement && el.matches('[data-player-mode-select]'))
      player.setMode(el.value);
    if (el instanceof HTMLInputElement && el.matches('[data-player-seek]')) seek(el, true);
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.matches('[data-player-seek]'))
      view.beginSeek(event.target);
  });
  document.addEventListener('pointerup', view.releaseSeek);
  document.addEventListener('pointercancel', () => {
    view.resetSeek();
    view.progress(player.clock());
  });
  document.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-player-controls]'))
      return;
    if (event.key === ' ') {
      event.preventDefault();
      player.toggle();
    }
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      const { position, duration } = player.clock();
      if (!Number.isFinite(duration)) return;
      event.preventDefault();
      player.seek(position + (event.key === 'ArrowLeft' ? -5 : 5));
    }
  });

  if ('mediaSession' in navigator) {
    const actions: [MediaSessionAction, () => void][] = [
      ['play', player.play],
      ['pause', player.pause],
      ['nexttrack', player.next],
      ['previoustrack', player.previous],
    ];
    for (const [action, handler] of actions) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        /* Older browsers omit some actions. */
      }
    }
  }
}
