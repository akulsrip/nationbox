import { getSettings } from './settings';

/** Sound effects synthesised with the Web Audio API: no audio files, no music. */
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

interface Note {
  /** Frequency in Hz. */
  f: number;
  /** Start offset and length in seconds. */
  at: number;
  len: number;
  type?: OscillatorType;
  gain?: number;
}

function play(notes: Note[]): void {
  const s = getSettings();
  if (s.muted || s.volume <= 0) return;
  const c = context();
  if (!c) return;
  const t0 = c.currentTime;
  for (const n of notes) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = n.type ?? 'sine';
    osc.frequency.value = n.f;
    const peak = (n.gain ?? 0.3) * s.volume;
    g.gain.setValueAtTime(0.0001, t0 + n.at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), t0 + n.at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
    osc.connect(g).connect(c.destination);
    osc.start(t0 + n.at);
    osc.stop(t0 + n.at + n.len + 0.02);
  }
}

export const sounds = {
  /** A soft tick for buttons. */
  click: () => play([{ f: 620, at: 0, len: 0.05, type: 'triangle', gain: 0.12 }]),
  /** A two-note chime for events and messages. */
  chime: () =>
    play([
      { f: 660, at: 0, len: 0.25 },
      { f: 880, at: 0.12, len: 0.4 },
    ]),
  /** A low two-tone alarm for wars. */
  alarm: () =>
    play([
      { f: 220, at: 0, len: 0.22, type: 'sawtooth', gain: 0.22 },
      { f: 165, at: 0.25, len: 0.22, type: 'sawtooth', gain: 0.22 },
      { f: 220, at: 0.5, len: 0.22, type: 'sawtooth', gain: 0.22 },
      { f: 165, at: 0.75, len: 0.3, type: 'sawtooth', gain: 0.22 },
    ]),
};
