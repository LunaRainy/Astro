import { withBase } from '../../lib/paths';
import {
  type PlaybackPhase,
  type PlayerPreference,
  type PlayMode,
  type Track,
  matchesMediaSource,
  nextIndex,
  playModes,
  modeLabels,
  modeDescriptions,
} from '../../lib/player-state';

export interface Clock {
  position: number;
  duration: number;
}

export interface PlaybackSnapshot extends Clock {
  track: Track;
  mode: PlayMode;
  phase: PlaybackPhase;
  playing: boolean;
  loaded: boolean;
  feedback: string;
  volume: number;
  muted: boolean;
}

interface PlaybackEvents {
  render(state: PlaybackSnapshot): void;
  progress(clock: Clock): void;
  announce(message: string): void;
  resetSeek(): void;
}

// One engine per persistent audio element. Page controls never own this state.
export function createPlayback(
  audio: HTMLAudioElement,
  playlist: readonly Track[],
  preference: PlayerPreference,
  save: (state: PlayerPreference) => void,
  events: PlaybackEvents,
) {
  audio.volume = preference.volume;
  audio.muted = preference.muted;
  let index = Math.max(
    0,
    playlist.findIndex((track) => track.id === preference.id),
  );
  let mode = preference.mode;
  let resume = preference.position;
  let loadedId = '';
  let phase: PlaybackPhase = 'idle';
  let generation = 0;
  let feedback = '';
  let lastStored = 0;
  const history: number[] = [];
  const current = () => playlist[index]!;
  const currentResource = () =>
    loadedId === current().id &&
    matchesMediaSource(audio.currentSrc || audio.src, withBase(current().src));

  // Until metadata arrives, a new media element reports zero even for a saved position.
  const clock = (): Clock => ({
    position: resume || (loadedId === current().id ? audio.currentTime : 0),
    duration: audio.duration,
  });
  function remember() {
    save({
      id: current().id,
      position: audio.ended ? 0 : clock().position,
      volume: audio.volume,
      muted: audio.muted,
      mode,
    });
    lastStored = Date.now();
  }
  function render() {
    const playing = !audio.paused && (phase === 'playing' || phase === 'seeking');
    events.render({
      ...clock(),
      track: current(),
      mode,
      phase,
      playing,
      loaded: Boolean(loadedId),
      feedback,
      volume: audio.volume,
      muted: audio.muted,
    });
    if ('mediaSession' in navigator)
      navigator.mediaSession.playbackState = playing
        ? 'playing'
        : phase === 'idle'
          ? 'none'
          : 'paused';
  }
  function status(text: string) {
    feedback = text;
    if (text) events.announce(text);
  }

  async function play(selected = index, fromHistory = false) {
    if (selected < 0 || selected >= playlist.length) return;
    const token = ++generation;
    events.resetSeek();
    if (selected !== index) {
      if (!fromHistory) history.push(index);
      resume = 0;
    }
    index = selected;
    phase = 'loading';
    status('');
    const retrying = loadedId === current().id && Boolean(audio.error);
    if (loadedId !== current().id || retrying) {
      // A failed resource must be selected again before play() can recover.
      if (retrying && audio.currentTime > 0) resume = audio.currentTime;
      audio.pause();
      audio.src = withBase(current().src);
      loadedId = current().id;
      audio.load();
    } else if (audio.ended) audio.currentTime = 0;
    render();
    try {
      await audio.play();
      if (token !== generation) return;
      if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined')
        navigator.mediaSession.metadata = new MediaMetadata({
          title: current().title,
          artist: current().artist,
        });
    } catch (error) {
      if (token !== generation || (error instanceof DOMException && error.name === 'AbortError'))
        return;
      phase = 'error';
      status(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? '浏览器暂停了播放，请再按一次播放按钮。'
          : '这首音乐暂时无法播放。请再次按播放重试，或检查文件路径、网络与音频格式。',
      );
    } finally {
      if (token === generation) {
        if (phase !== 'error') phase = audio.ended ? 'ended' : audio.paused ? 'paused' : 'playing';
        render();
        remember();
      }
    }
  }
  function cancelPending() {
    remember();
    generation++;
    phase = 'paused';
    resume = clock().position;
    loadedId = '';
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    render();
  }
  function toggle() {
    if (phase === 'loading') cancelPending();
    else if (audio.paused) void play();
    else audio.pause();
  }
  function next(ended = false) {
    const selected = nextIndex(index, playlist.length, mode, ended);
    if (selected < 0) {
      phase = 'ended';
      status('歌单已播完。');
      remember();
      render();
      return;
    }
    if (selected === index && ended) audio.currentTime = 0;
    void play(selected);
  }
  function previous() {
    const selected =
      mode === 'shuffle' && history.length
        ? history.pop()!
        : (index - 1 + playlist.length) % playlist.length;
    void play(selected, true);
  }

  audio.addEventListener('loadedmetadata', () => {
    if (!currentResource()) return;
    if (resume > 0 && Number.isFinite(audio.duration))
      audio.currentTime = resume < audio.duration - 1 ? resume : 0;
    resume = 0;
    events.progress(clock());
  });
  audio.addEventListener('timeupdate', () => {
    if (!currentResource()) return;
    events.progress(clock());
    if (Date.now() - lastStored > 5000) remember();
  });
  audio.addEventListener('play', render);
  audio.addEventListener('pause', () => {
    if (!currentResource()) return;
    if (audio.paused && phase !== 'error') phase = audio.ended ? 'ended' : 'paused';
    render();
    remember();
  });
  audio.addEventListener('playing', () => {
    if (!currentResource() || audio.paused) return;
    phase = 'playing';
    render();
  });
  audio.addEventListener('waiting', () => {
    if (!currentResource() || audio.paused) return;
    phase = 'loading';
    render();
  });
  audio.addEventListener('seeking', () => {
    if (!currentResource() || phase === 'loading' || phase === 'error') return;
    phase = 'seeking';
    render();
  });
  audio.addEventListener('seeked', () => {
    if (!currentResource() || phase !== 'seeking') return;
    phase = audio.paused ? 'paused' : 'playing';
    render();
  });
  function syncVolume() {
    render();
    remember();
  }
  audio.addEventListener('volumechange', syncVolume);
  audio.addEventListener('ended', () => {
    if (currentResource() && audio.ended) next(true);
  });
  audio.addEventListener('error', () => {
    if (currentResource() && audio.error) {
      phase = 'error';
      status('音频加载失败。请再次按播放重试，或检查文件与网络。');
      render();
    }
  });

  return {
    clock,
    render,
    remember,
    toggle,
    previous,
    next: () => next(),
    play: () => void play(),
    pause: () => audio.pause(),
    select(id: string) {
      const chosen = playlist.findIndex((track) => track.id === id);
      if (chosen === index && !audio.paused) toggle();
      else void play(chosen);
    },
    toggleMute() {
      audio.muted = !audio.muted;
      syncVolume();
    },
    setVolume(value: number) {
      audio.volume = value;
      if (value > 0) audio.muted = false;
      syncVolume();
    },
    setMode(value: string) {
      if (!playModes.includes(value as PlayMode)) return;
      mode = value as PlayMode;
      render();
      remember();
      events.announce(`已切换为${modeLabels[mode]}。${modeDescriptions[mode]}`);
    },
    seek(position: number) {
      if (!Number.isFinite(position) || !Number.isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration, position));
      events.progress(clock());
    },
  };
}

export type Playback = ReturnType<typeof createPlayback>;
