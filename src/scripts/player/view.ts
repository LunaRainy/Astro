import { withBase } from '../../lib/paths';
import { coverPath, modeDescriptions, timeLabel, type Track } from '../../lib/player-state';
import { createDialogController } from '../../lib/dialog';
import type { Clock, PlaybackSnapshot } from './engine';

export function createPlayerView(
  root: HTMLElement,
  playlist: readonly Track[],
  initiallyMinimized: boolean,
  saveMinimized: (value: boolean) => void,
) {
  let minimized = initiallyMinimized;
  let expanded = false;
  let dragging: HTMLInputElement | null = null;
  let seekPreview: number | null = null;
  const titles = new Map(playlist.map(({ id, title }) => [id, title]));
  const each = <T extends Element = HTMLElement>(selector: string, fn: (el: T) => void) =>
    document.querySelectorAll<T>(selector).forEach(fn);

  // Build the rows only on first open, even when the music room has already been replaced.
  let queue: ReturnType<typeof createDialogController> | undefined;
  function openQueue(source: HTMLElement) {
    const dialog = root.querySelector<HTMLDialogElement>('dialog');
    if (!dialog) return false;
    if (!queue) {
      queue = createDialogController(dialog, {
        initialFocus: () => dialog.querySelector<HTMLButtonElement>('[data-queue-close]'),
      });
      if (queue.supported) {
        const template = dialog.querySelector<HTMLTemplateElement>('[data-queue-item]')!;
        const rows = dialog.querySelector('.queue-tracks')!;
        dialog.querySelector('.queue-intro')!.textContent = `${playlist.length} 首`;
        playlist.forEach((track, index) => {
          const row = template.content.firstElementChild!.cloneNode(true) as HTMLButtonElement;
          row.dataset.playTrack = track.id;
          row.firstElementChild!.textContent = String(index + 1).padStart(2, '0');
          row.querySelector('img')!.src = withBase(coverPath(track, 'thumbnail'));
          row.querySelector('strong')!.textContent = track.title;
          row.querySelector('small')!.textContent = track.artist;
          row.querySelector<HTMLElement>('span:last-child')!.dataset.trackState = track.id;
          rows.append(row);
        });
      }
    }
    if (!queue.supported) location.assign(withBase('music/#playlist-title'));
    return queue.open(source);
  }
  function announce(text: string) {
    each('[data-player-announcement]', (el) => {
      el.textContent = text;
    });
  }
  function syncPanel() {
    root.classList.toggle('is-minimized', minimized);
    each<HTMLElement>('[data-player-panel]', (el) => {
      el.hidden = minimized;
      el.inert = minimized;
    });
    each<HTMLElement>('[data-player-capsule]', (el) => {
      el.hidden = !minimized;
      el.inert = !minimized;
    });
  }
  function setMinimized(value: boolean) {
    minimized = value;
    syncPanel();
    saveMinimized(value);
    root
      .querySelector<HTMLButtonElement>(value ? '.capsule-expand' : '[data-player-minimize]')
      ?.focus({ preventScroll: true });
    announce(value ? '播放器已收起，播放状态保持不变。' : '播放器已展开。');
  }
  function resetSeek() {
    dragging = null;
    seekPreview = null;
  }
  function findProgressControls() {
    return {
      current: document.querySelectorAll<HTMLElement>('[data-player-current]'),
      duration: document.querySelectorAll<HTMLElement>('[data-player-duration]'),
      seek: document.querySelectorAll<HTMLInputElement>('[data-player-seek]'),
    };
  }
  let progressControls = findProgressControls();

  function progress(clock: Clock) {
    const { duration } = clock;
    const position = seekPreview ?? clock.position;
    const elapsed = timeLabel(position);
    const total = timeLabel(duration);
    progressControls.current.forEach((el) => {
      if (el.textContent !== elapsed) el.textContent = elapsed;
    });
    progressControls.duration.forEach((el) => {
      if (el.textContent !== total) el.textContent = total;
    });
    const disabled = !Number.isFinite(duration) || duration <= 0;
    const valueText = `${elapsed} / ${total}`;
    progressControls.seek.forEach((input) => {
      if (input.disabled !== disabled) input.disabled = disabled;
      if (input !== dragging)
        input.value = duration > 0 ? String((position / duration) * 1000) : '0';
      if (input.getAttribute('aria-valuetext') !== valueText)
        input.setAttribute('aria-valuetext', valueText);
    });
  }
  function render(state: PlaybackSnapshot) {
    const { track, phase, playing, feedback, volume, muted, mode } = state;
    const pending = phase === 'loading';
    root.hidden = phase === 'idle' && !document.querySelector('.full-player');
    root.dataset.playbackState = phase;
    root.classList.toggle('is-playing', playing);
    root.classList.toggle('is-expanded', expanded);
    syncPanel();
    each<HTMLElement>('[data-capsule-alert]', (el) => {
      el.hidden = !feedback;
    });
    each('[data-capsule-description]', (el) => {
      el.textContent = `${track.title}，${phase === 'loading' ? '加载中' : phase === 'error' ? '播放失败' : playing ? '正在播放' : '已暂停'}${feedback ? `。${feedback}` : ''}`;
    });
    each('[data-player-restore]', (el) => {
      el.setAttribute(
        'aria-label',
        `${track.title}，展开播放器${feedback ? '，查看播放提示' : ''}`,
      );
      el.setAttribute('title', `${track.title} · 展开播放器${feedback ? '，查看播放提示' : ''}`);
    });
    each('[data-player-title]', (el) => {
      el.textContent = track.title;
    });
    each('[data-player-artist]', (el) => {
      el.textContent = track.artist;
    });
    each<HTMLImageElement>('[data-player-cover]', (el) => {
      const size = el.dataset.playerCover === 'thumbnail' ? 'thumbnail' : 'full';
      const src = withBase(coverPath(track, size));
      if (el.getAttribute('src') !== src) el.src = src;
    });
    each('[data-player-toggle]', (el) => {
      el.setAttribute('aria-label', pending ? '取消加载' : playing ? '暂停' : '播放');
      el.setAttribute('aria-busy', String(pending));
    });
    each<HTMLElement>('[data-play-icon]', (el) => {
      el.hidden = playing;
    });
    each<HTMLElement>('[data-pause-icon]', (el) => {
      el.hidden = !playing;
    });
    each<HTMLInputElement>('[data-player-volume]', (el) => {
      el.value = String(volume);
    });
    each('[data-player-mute]', (el) => {
      el.setAttribute('aria-pressed', String(muted));
      el.setAttribute('aria-label', muted ? '恢复声音' : '静音');
    });
    each<HTMLSelectElement>('[data-player-mode-select]', (el) => {
      el.value = mode;
    });
    each<HTMLElement>('[data-mode-icon]', (el) => {
      el.hidden = el.dataset.modeIcon !== mode;
    });
    each('[data-mode-hint]', (el) => {
      el.textContent = modeDescriptions[mode];
    });
    each('[data-mini-expand]', (el) => {
      el.setAttribute('aria-expanded', String(expanded));
      el.setAttribute(
        'aria-label',
        `${track.title} ${track.artist}，${expanded ? '收起' : '展开'}播放进度`,
      );
    });
    each<HTMLElement>('[data-play-track]', (el) => {
      const selected = el.dataset.playTrack === track.id;
      el.classList.toggle('current-track', selected);
      el.setAttribute('aria-pressed', String(selected && playing));
      el.setAttribute(
        'aria-label',
        `${selected && pending ? '取消加载' : selected && playing ? '暂停' : '播放'} ${titles.get(el.dataset.playTrack || '') || ''}`,
      );
    });
    each<HTMLElement>('[data-track-state]', (el) => {
      el.textContent =
        el.dataset.trackState === track.id
          ? pending
            ? '加载中'
            : playing
              ? '播放中'
              : '已选择'
          : '播放';
    });
    each('[data-player-feedback]', (el) => {
      el.textContent = pending ? '加载中，再按一次可取消' : feedback;
    });
    progress(state);
  }
  return {
    announce,
    render,
    openQueue,
    setMinimized,
    progress,
    resetSeek,
    closeQueue: (restoreFocus = true) => queue?.close(restoreFocus),
    toggleExpanded() {
      expanded = !expanded;
    },
    beginSeek(input: HTMLInputElement) {
      dragging = input;
    },
    releaseSeek() {
      dragging = null;
    },
    previewSeek(input: HTMLInputElement, position: number, clock: Clock) {
      if (dragging !== input) return false;
      seekPreview = position;
      progress(clock);
      return true;
    },
    refreshControls() {
      // Native links remain usable without JavaScript and until the player is ready.
      each<HTMLAnchorElement>('.music-playlist a[data-play-track]', (link) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = link.className;
        button.dataset.playTrack = link.dataset.playTrack;
        button.append(...link.childNodes);
        link.replaceWith(button);
      });
      document.querySelector<HTMLElement>('.full-player')?.removeAttribute('inert');
      progressControls = findProgressControls();
    },
  };
}

export type PlayerView = ReturnType<typeof createPlayerView>;
