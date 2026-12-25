/**
 * Playing a sighting's recording again. A native player stays at the end once a clip has finished, so a plain
 * playAsync() does nothing there; rewinding on finish lets the next tap start from the beginning. Pure (the
 * sound is passed in), so it runs under the Node test runner.
 */
export interface Rewindable {
  stopAsync: () => Promise<unknown>;
}

export interface PlaybackStatus {
  isLoaded: boolean;
  didJustFinish?: boolean;
}

/** Status listener for a loaded sound: on finish, show "Play" again and move back to the start. */
export function onPlaybackStatus(sound: Rewindable, setPlaying: (playing: boolean) => void) {
  return (status: PlaybackStatus) => {
    if (!status.isLoaded || !status.didJustFinish) return;
    setPlaying(false);
    // stopAsync pauses and seeks to 0. A failure (sound already unloaded) needs no handling.
    sound.stopAsync().catch(() => {});
  };
}
