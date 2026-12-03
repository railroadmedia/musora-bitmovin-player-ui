import { CHIME_AUDIO_DATA_URI, MAGIC_AUDIO_DATA_URI, WHOOSH_AUDIO_DATA_URI, WHOOSH_DURATION_MS } from './SoundAssets';

declare const window: {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  atob: (data: string) => string;
};

// Clamp how far playbackRate can stretch the whoosh — beyond this it pitch-shifts past
// recognizable, so it plays at the capped rate instead (see `stopAfterMs` for the rest).
const MIN_PLAYBACK_RATE = 0.5;
const MAX_PLAYBACK_RATE = 2;

// A hard-stopped clip ramps out over this long first, so truncating it early (see `play`'s
// `stopAfterMs`) never clicks/pops at the cut.
const STOP_FADE_OUT_S = 0.02;

// Per-asset volume, 0 (silent) to 1 (clip's own recorded level) — tweak to balance the mix.
export const WHOOSH_VOLUME = 0.5;
export const CHIME_VOLUME = 0.6;
export const MAGIC_SPARKLE_VOLUME = 0.15;

// Toggled from the MusoraApp side — see the `setAnimationSoundsEnabled` message handler in
// MusoraStandardEndScreen.ts. Defaults on; RN sends the real user setting once mounted.
let animationSoundsEnabled = true;

export function setAnimationSoundsEnabled(enabled: boolean): void {
  animationSoundsEnabled = enabled;
}

let audioContext: AudioContext | null = null;
const bufferCache = new Map<string, Promise<AudioBuffer>>();

function getAudioContext(): AudioContext | null {
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  if (!audioContext) {
    audioContext = new Ctor();
  }
  return audioContext;
}

// iOS WebKit only honors AudioContext.resume() inside the same call stack as a real user
// gesture — confirmed suspended on-device even after a setTimeout-deferred play() call tried to
// resume it. Resuming once, synchronously, on the page's first tap keeps the context usable for
// every later async play() call this session.
let unlockListenerAttached = false;
function unlockAudioContextOnFirstGesture(): void {
  if (unlockListenerAttached) {
    return;
  }
  unlockListenerAttached = true;
  const unlock = (): void => {
    void getAudioContext()?.resume();
  };
  document.addEventListener('touchend', unlock, { once: true });
  document.addEventListener('mousedown', unlock, { once: true });
}
unlockAudioContextOnFirstGesture();

function dataUriToArrayBuffer(dataUri: string): ArrayBuffer {
  const base64 = dataUri.slice(dataUri.indexOf(',') + 1);
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function loadBuffer(context: AudioContext, dataUri: string): Promise<AudioBuffer> {
  const cached = bufferCache.get(dataUri);
  if (cached !== undefined) {
    return cached;
  }
  const promise = context.decodeAudioData(dataUriToArrayBuffer(dataUri));
  bufferCache.set(dataUri, promise);
  return promise;
}

// `GainNode.gain` is linear amplitude, but perceived loudness is roughly logarithmic — linear 0.5
// reads as closer to 70-80% as loud, not 50%. Squaring maps the 0-1 `volume` param (perceived
// loudness) onto the gain value that actually sounds like that fraction as loud.
function perceivedVolumeToGain(volume: number): number {
  return volume * volume;
}

// `stopAfterMs`, when given, hard-stops playback at that point even if the (rate-adjusted) clip
// is still going — e.g. a whoosh tightened to a window much shorter than its own natural length.
function play(dataUri: string, playbackRate = 1, volume = 1, stopAfterMs?: number): void {
  if (!animationSoundsEnabled) {
    return;
  }
  const context = getAudioContext();
  if (!context) {
    return;
  }
  // Playback is always tied to a user gesture earlier in the same session (pressing play on the
  // lesson video), but a context can still come up suspended on some WebViews.
  void context.resume();

  loadBuffer(context, dataUri)
    .then(buffer => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;

      const gainValue = perceivedVolumeToGain(volume);
      const gain = context.createGain();
      gain.gain.value = gainValue;
      source.connect(gain);
      gain.connect(context.destination);
      source.start();

      if (stopAfterMs === undefined) {
        return;
      }

      // Ramping out first avoids the click/pop a stop() mid-waveform would otherwise cause.
      const stopTime = context.currentTime + stopAfterMs / 1000;
      const fadeStartTime = Math.max(context.currentTime, stopTime - STOP_FADE_OUT_S);
      gain.gain.setValueAtTime(gainValue, fadeStartTime);
      gain.gain.linearRampToValueAtTime(0, stopTime);
      source.stop(stopTime);
    })
    .catch(() => {
      // Playback is a non-essential enhancement to the visual animation — a decode/playback
      // failure on some device/WebView combination shouldn't break the end screen itself.
    });
}

/**
 * Time-stretches the whoosh to `durationMs` (capped — see `MAX_PLAYBACK_RATE`), hard-stopping at
 * `durationMs` if the capped rate alone can't shrink it that far.
 */
export function playWhooshForSweep(durationMs: number): void {
  if (durationMs <= 0) {
    return;
  }
  const rawRate = WHOOSH_DURATION_MS / durationMs;
  const playbackRate = Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rawRate));
  play(WHOOSH_AUDIO_DATA_URI, playbackRate, WHOOSH_VOLUME, durationMs);
}

/** Plays the whoosh at its natural length/pitch, with no stretch or truncation. */
export function playWhoosh(): void {
  play(WHOOSH_AUDIO_DATA_URI, 1, WHOOSH_VOLUME);
}

/** Plays the chime alone — a single ring segment/fill completing (no sparks involved). */
export function playChime(): void {
  play(CHIME_AUDIO_DATA_URI, 1, CHIME_VOLUME);
}

/** Plays the magic sparkle alone — in step with a sparks burst that has no chime of its own. */
export function playMagicSparkle(): void {
  play(MAGIC_AUDIO_DATA_URI, 1, MAGIC_SPARKLE_VOLUME);
}

/** Chime + magic together. Only if the chime hasn't already played separately elsewhere, or it doubles up. */
export function playGoalCelebrationChime(): void {
  playChime();
  playMagicSparkle();
}
