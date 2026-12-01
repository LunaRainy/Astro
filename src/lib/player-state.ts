export type PlayMode = 'sequence' | 'repeat-one' | 'shuffle';
export type PlaybackPhase =
  'idle' | 'loading' | 'playing' | 'paused' | 'seeking' | 'ended' | 'error';

/** Media events can be queued after src changes; only the selected resource may update UI. */
export function matchesMediaSource(actual: string, expected: string) {
  if (!actual) return false;
  try {
    const source = new URL(actual, 'https://media.invalid/');
    return source.href === new URL(expected, source).href;
  } catch {
    return false;
  }
}
export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  sourceUrl?: string;
  src: string;
  cover?: string;
  thumbnail?: string;
  demo: boolean;
}
export function coverPath(track: Track | undefined, size: 'thumbnail' | 'full') {
  if (size === 'thumbnail' && track?.thumbnail) return track.thumbnail;
  return track?.cover || 'images/avatar.svg';
}

export interface PlayerPreference {
  id: string;
  position: number;
  volume: number;
  muted: boolean;
  mode: PlayMode;
}
export const playModes: PlayMode[] = ['sequence', 'repeat-one', 'shuffle'];
export const modeLabels: Record<PlayMode, string> = {
  sequence: '顺序播放',
  'repeat-one': '单曲循环',
  shuffle: '随机播放',
};
export const modeDescriptions: Record<PlayMode, string> = {
  sequence: '按歌单顺序播放，最后一首结束后停止。',
  'repeat-one': '当前歌曲结束后重新播放；下一首仍可手动切换。',
  shuffle: '随机选择下一首，多首歌曲时不会连续播放同一首。',
};

export function parsePreference(
  raw: string | null,
  playlist?: readonly Pick<Track, 'id'>[],
): PlayerPreference {
  const fallback: PlayerPreference = {
    id: '',
    position: 0,
    volume: 0.55,
    muted: false,
    mode: 'sequence',
  };
  try {
    const value = JSON.parse(raw || 'null');
    if (!value || typeof value !== 'object') return fallback;
    const id = typeof value.id === 'string' ? value.id : '';
    const knownTrack = playlist === undefined || playlist.some((track) => track.id === id);
    return {
      id: knownTrack ? id : '',
      position: knownTrack && Number.isFinite(value.position) ? Math.max(0, value.position) : 0,
      volume: Number.isFinite(value.volume)
        ? Math.max(0, Math.min(1, value.volume))
        : fallback.volume,
      mode: playModes.includes(value.mode) ? value.mode : fallback.mode,
      muted: value.muted === true,
    };
  } catch {
    return fallback;
  }
}

export function nextIndex(
  index: number,
  count: number,
  mode: PlayMode,
  ended = false,
  random = Math.random,
): number {
  if (count <= 0) return -1;
  if (mode === 'repeat-one' && ended) return Math.max(0, index);
  if (mode === 'shuffle') {
    if (count === 1) return 0;
    const pick = Math.min(count - 2, Math.floor(Math.max(0, random()) * (count - 1)));
    return pick >= index ? pick + 1 : pick;
  }
  if (ended && index >= count - 1) return -1;
  return (index + 1) % count;
}

export function timeLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}
