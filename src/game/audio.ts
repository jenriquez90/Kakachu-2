import { SOUND_BASE, SOUND_FILES, type SoundName } from './assets';

const MUTE_KEY = 'kakachu.muted';

/**
 * Web Audio playback. Browsers only allow audio after a user gesture, so the
 * AudioContext is created on the first key press or tap (`unlock`). Sound
 * files are fetched up front and decoded once the context exists. If a
 * browser can't decode Ogg Vorbis, the game simply stays silent.
 */
export class SoundBoard {
  private ctx: AudioContext | null = null;
  private readonly raw = new Map<SoundName, Promise<ArrayBuffer | null>>();
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private readonly playing = new Map<SoundName, AudioBufferSourceNode>();
  private gain: GainNode | null = null;
  /** Suspended on purpose (game paused): unlock() must not resume it. */
  private held = false;
  muted: boolean;

  constructor() {
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
    for (const name of Object.keys(SOUND_FILES) as SoundName[]) {
      this.raw.set(
        name,
        fetch(SOUND_BASE + SOUND_FILES[name])
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null),
      );
    }
  }

  /** Call from a user gesture handler. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !this.held) void this.ctx.resume();
      return;
    }
    // Callers unlock before handling the jump, so a missing or disabled Web Audio
    // must leave the game silent, not throw.
    if (typeof AudioContext === 'undefined') return;
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.muted ? 0 : 1;
    this.gain.connect(this.ctx.destination);
    for (const [name, pending] of this.raw) {
      void pending.then(async (data) => {
        if (!data || !this.ctx) return;
        try {
          this.buffers.set(name, await this.ctx.decodeAudioData(data.slice(0)));
        } catch {
          console.warn(`Kakachu: this browser can't play ${SOUND_FILES[name]}`);
        }
      });
    }
  }

  play(name: SoundName): void {
    const buffer = this.buffers.get(name);
    if (!this.ctx || !this.gain || !buffer) return;
    this.stop(name);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    source.onended = () => {
      if (this.playing.get(name) === source) this.playing.delete(name);
    };
    source.start();
    this.playing.set(name, source);
  }

  stop(name: SoundName): void {
    const source = this.playing.get(name);
    if (source) {
      try {
        source.stop();
      } catch {
        // already stopped
      }
      this.playing.delete(name);
    }
  }

  /** Stops every sound and ends a pause hold, so the next unlock() can resume the context. */
  stopAll(): void {
    for (const name of [...this.playing.keys()]) this.stop(name);
    this.held = false;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    if (this.gain) this.gain.gain.value = muted ? 0 : 1;
  }

  suspend(): void {
    this.held = true;
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    this.held = false;
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }
}
