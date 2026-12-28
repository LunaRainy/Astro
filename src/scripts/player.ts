import type { Track } from '../lib/player-state';
import { playerPreferences } from './player/preferences';
import { createPlayback } from './player/engine';
import { createPlayerView } from './player/view';
import { bindPlayerControls } from './player/controls';

function mountPlayer() {
  const root = document.getElementById('persistent-player');
  const audio = root?.querySelector<HTMLAudioElement>('audio');
  const dock = document.querySelector<HTMLTemplateElement>('[data-player-dock]');
  const data = document.querySelector('[data-playlist]');
  if (!root || !audio || !dock || !data?.textContent) return;
  const playlist: Track[] = JSON.parse(data.textContent);
  if (!playlist.length) return;
  document.removeEventListener('astro:page-load', mountPlayer);
  // Astro keeps this root even when the first document was an article without any controls.
  root.append(dock.content);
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
  function refresh() {
    view.refreshControls();
    player.render();
    observeTransport();
  }
  document.addEventListener('astro:page-load', refresh);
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
  refresh();
}

// A fast navigation can replace the music room while this module is still downloading.
document.addEventListener('astro:page-load', mountPlayer);
mountPlayer();
