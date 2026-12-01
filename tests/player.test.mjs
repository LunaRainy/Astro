import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  nextIndex,
  parsePreference,
  timeLabel,
  matchesMediaSource,
} from '../src/lib/player-state.ts';

test('removed demos and previews cannot return through a saved playback preference', async () => {
  const tracks = JSON.parse(
    await readFile(new URL('../src/data/music.json', import.meta.url), 'utf8'),
  );
  for (const id of [
    'paper-light',
    'tori-no-uta-preview',
    'nagisa-preview',
    'last-regrets-preview',
  ]) {
    assert(!tracks.some((track) => track.id === id));
    assert.deepEqual(
      parsePreference(JSON.stringify({ id, position: 22, volume: 0.4, mode: 'shuffle' }), tracks),
      { id: '', position: 0, volume: 0.4, muted: false, mode: 'shuffle' },
    );
  }
});

test('sequence ends at the last track; manual next still allows wrap-around', () => {
  assert.equal(nextIndex(1, 3, 'sequence', true), 2);
  assert.equal(nextIndex(2, 3, 'sequence', true), -1);
  assert.equal(nextIndex(2, 3, 'sequence'), 0);
  assert.equal(nextIndex(0, 0, 'sequence'), -1);
});
test('repeat only repeats on ended; shuffle never immediately repeats with several tracks', () => {
  assert.equal(nextIndex(1, 3, 'repeat-one', true), 1);
  assert.equal(nextIndex(1, 3, 'repeat-one'), 2);
  for (let current = 0; current < 5; current++)
    for (const value of [0, 0.2, 0.5, 0.999]) {
      const chosen = nextIndex(current, 5, 'shuffle', false, () => value);
      assert.notEqual(chosen, current);
      assert(chosen >= 0 && chosen < 5);
    }
  assert.equal(nextIndex(0, 1, 'shuffle'), 0);
});
test('corrupted or out-of-range preferences cannot create invalid audio state', () => {
  assert.equal(parsePreference('{broken').volume, 0.55);
  assert.deepEqual(parsePreference('{"id":"track","position":-20,"volume":8,"mode":"unknown"}'), {
    id: 'track',
    position: 0,
    volume: 1,
    muted: false,
    mode: 'sequence',
  });
  assert.equal(timeLabel(95), '1:35');
  assert.equal(timeLabel(NaN), '--:--');
});
test('removed tracks cannot transfer their saved position to the first available track', () => {
  const playlist = [{ id: 'available' }];
  const saved = { id: 'removed', position: 42, volume: 0.3, mode: 'shuffle' };
  assert.deepEqual(parsePreference(JSON.stringify(saved), playlist), {
    ...saved,
    id: '',
    position: 0,
    muted: false,
  });
  assert.equal(parsePreference(JSON.stringify({ ...saved, id: '' }), playlist).position, 0);
  assert.equal(
    parsePreference(JSON.stringify({ ...saved, id: 'available' }), playlist).position,
    42,
  );
  assert.equal(parsePreference(JSON.stringify(saved), []).position, 0);
});

test('mute retains a separate volume and old media sources cannot match a replacement', () => {
  assert.equal(parsePreference('{"muted":true,"volume":0.42}').muted, true);
  assert.equal(parsePreference('{"muted":"true"}').muted, false);
  assert.equal(
    matchesMediaSource('https://example.test/Astro/music/new.mp3', '/Astro/music/new.mp3'),
    true,
  );
  assert.equal(
    matchesMediaSource('https://example.test/Astro/music/old.mp3', '/Astro/music/new.mp3'),
    false,
  );
  assert.equal(matchesMediaSource('', '/Astro/music/new.mp3'), false);
});
