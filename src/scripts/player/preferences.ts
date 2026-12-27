import { parsePreference, type PlayerPreference, type Track } from '../../lib/player-state';

// A failed read or write must never affect the live session or start playback.
function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Optional persistence. */
  }
}

export function playerPreferences(base: string, playlist: readonly Track[]) {
  const key = `shijian:${base}:player-v3`;
  const minimizedKey = `${key}:minimized`;
  return {
    playback: parsePreference(read(key), playlist),
    minimized: read(minimizedKey) !== 'false',
    savePlayback: (state: PlayerPreference) => write(key, JSON.stringify(state)),
    saveMinimized: (value: boolean) => write(minimizedKey, String(value)),
  };
}
