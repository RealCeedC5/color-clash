// Tiny synthesised sound effects (no audio files needed).
let ctx: AudioContext | null = null;
let enabled = true;
export const setSoundEnabled = (v: boolean) => (enabled = v);

function ac() {
  if (!ctx) {
    const C = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur = 0.12, type: OscillatorType = 'sine', gain = 0.08, delay = 0, slideTo?: number) {
  if (!enabled) return;
  const a = ac();
  if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  drop: () => tone(520 + Math.random() * 160, 0.09, 'sine', 0.07, 0, 260),
  remove: () => tone(300, 0.08, 'triangle', 0.05, 0, 420),
  click: () => tone(880, 0.04, 'square', 0.02),
  tick: () => tone(1200, 0.05, 'square', 0.025),
  go: () => [523, 659, 784].forEach((f, i) => tone(f, 0.16, 'triangle', 0.07, i * 0.07)),
  submit: () => [392, 523, 784].forEach((f, i) => tone(f, 0.22, 'sine', 0.07, i * 0.05)),
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.08, i * 0.11)),
  error: () => tone(180, 0.18, 'sawtooth', 0.04),
};
