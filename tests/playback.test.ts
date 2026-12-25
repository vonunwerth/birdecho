import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { onPlaybackStatus } from '../src/lib/playback';

/** Behaves like the native player: it stays at the end after finishing, and play() there is silent. */
function fakeSound(length: number) {
  const s = {
    position: 0,
    heard: 0,
    listener: (_: { isLoaded: boolean; didJustFinish?: boolean }) => {},
    async playAsync() {
      if (s.position >= length) return;
      s.position = length;
      s.heard += 1;
      s.listener({ isLoaded: true, didJustFinish: true });
    },
    async stopAsync() {
      s.position = 0;
    },
  };
  return s;
}

describe('recording playback', () => {
  it('can be played again after it finished', async () => {
    const sound = fakeSound(10);
    let playing = true;
    sound.listener = onPlaybackStatus(sound, (p) => (playing = p));
    await sound.playAsync();
    assert.equal(playing, false);
    await sound.playAsync();
    await sound.playAsync();
    assert.equal(sound.heard, 3);
  });

  it('leaves the position alone while the clip is still running', () => {
    let stops = 0;
    const listener = onPlaybackStatus({ stopAsync: async () => void stops++ }, () => assert.fail('not finished'));
    listener({ isLoaded: true, didJustFinish: false });
    listener({ isLoaded: false });
    assert.equal(stops, 0);
  });
});
