import type { Track } from '../lib/player-state';
import { playerPreferences } from './player/preferences';
import { createPlayback } from './player/engine';
import { createPlayerView } from './player/view';
import { bindPlayerControls } from './player/controls';

const root = document.getElementById('persistent-player');
const audio = root?.querySelector<HTMLAudioElement>('audio');
const playlist: Track[] = JSON.parse(root?.querySelector('[data-playlist]')?.textContent || '[]');

if (root && audio && playlist.length) {
  // This entry is loaded by the music page only. Astro preserves the root and its audio.
  audio.dataset.instance = crypto.randomUUID?.() || String(Date.now());
  const prefs = playerPreferences(document.body.dataset.base || '/', playlist);
  const view = createPlayerView(root, playlist, prefs.minimized, prefs.saveMinimized);
  const player = createPlayback(audio, playlist, prefs.playback, prefs.savePlayback, view);
  bindPlayerControls(player, view);

  // Observe the actual transport buttons so scrolling to the queue restores the dock.
  const observer =
    typeof IntersectionObserver !== 'undefined' &&
    new IntersectionObserver(
      ([entry]) => root.toggleAttribute('data-main-away', entry.intersectionRatio < 0.9),
      { threshold: 0.9, rootMargin: '-80px 0px -64px' },
    );
  const observeTransport = () => {
    if (!observer) {
      root.setAttribute('data-main-away', '');
      return;
    }
    observer.disconnect();
    root.removeAttribute('data-main-away');
    const buttons = document.querySelector('.full-player .player-buttons');
    if (buttons) observer.observe(buttons);
  };
  document.addEventListener('astro:page-load', () => {
    observeTransport();
    view.refreshControls();
    player.render();
  });
  document.addEventListener('astro:before-swap', () => {
    if (observer) observer.disconnect();
    view.closeQueue(false);
    view.resetSeek();
    player.remember();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) player.remember();
  });
  window.addEventListener('pagehide', player.remember);
  observeTransport();
  player.render();
}
