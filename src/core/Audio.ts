/**
 * Sound. Phonemes are HUMAN recordings (Pronunciation Studio, non-profit
 * educational permission) and are never synthesised. Everything else — sound
 * effects and the music loop — is synthesised in WebAudio, so no other audio
 * files ship.
 *
 * Whole words (CVC + sight words) are Fish Audio Drama 3 takes in the "Amy A"
 * cloned voice, made by tools/make_voice.py.
 *
 * Phonemes and words play on their own bus and duck the music so the letter sound is
 * always the clearest thing the player hears.
 */
const MUTE = new URLSearchParams(location.search).has('mute');

export class Audio {
  ctx: AudioContext;
  private master: GainNode;
  private sfx: GainNode;
  private music: GainNode;
  private voice: GainNode;
  private noiseBuf: AudioBuffer;
  private phonemes = new Map<string, AudioBuffer>();
  private words = new Map<string, AudioBuffer>();
  private lastPlay = new Map<string, number>();
  private musicOn = false;
  private step = 0;
  private nextNote = 0;
  intensity = 0;   // 0 calm, 1 boss
  muted = MUTE;

  constructor() {
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.55; this.sfx.connect(this.master);
    this.music = this.ctx.createGain(); this.music.gain.value = 0.32; this.music.connect(this.master);
    this.voice = this.ctx.createGain(); this.voice.gain.value = 1.5; this.voice.connect(this.master);
    const n = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, n, n);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  async loadPhonemes() {
    const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
    await Promise.all(letters.map(async (ch) => {
      try {
        const res = await fetch(`audio/phonemes/${ch}.wav`);
        this.phonemes.set(ch, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      } catch (e) { console.warn('phoneme missing', ch, e); }
    }));
  }

  /** Load the recorded words. A word with no recording just stays silent. */
  async loadWords(list: string[]) {
    await Promise.all([...new Set(list)].map(async (w) => {
      try {
        const res = await fetch(`audio/words/${w}.mp3`);
        if (!res.ok) return;
        this.words.set(w, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      } catch { /* missing or undecodable: silent */ }
    }));
  }

  hasWord(w: string) { return this.words.has(w); }

  /** Say a whole word. Returns its duration (0 if there is no recording). */
  word(w: string, when = 0): number {
    const buf = this.words.get(w);
    if (!buf) return 0;
    return this.playVoice(buf, when);
  }

  private playVoice(buf: AudioBuffer, when: number) {
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voice);
    src.start(t);
    this.music.gain.cancelScheduledValues(t);
    this.music.gain.setTargetAtTime(0.08, t, 0.03);
    this.music.gain.setTargetAtTime(0.32, t + buf.duration + 0.1, 0.25);
    return buf.duration;
  }

  resume() { if (this.ctx.state !== 'running') this.ctx.resume(); }

  toggleMute() {
    this.muted = !this.muted;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  /** Play a letter's sound. Returns its duration in seconds. */
  phoneme(ch: string, when = 0): number {
    const buf = this.phonemes.get(ch);
    if (!buf) return 0.3;
    return this.playVoice(buf, when);   // ducks the music under the voice
  }

  // ---------------------------------------------------------------- synth kit
  private rate(name: string, minGap: number) {
    const now = this.ctx.currentTime;
    if (now - (this.lastPlay.get(name) ?? -1) < minGap) return false;
    this.lastPlay.set(name, now);
    return true;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, when = 0, dest: AudioNode = this.sfx) {
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, f0: number, f1: number, q = 1, when = 0, type: BiquadFilterType = 'lowpass') {
    const t = this.ctx.currentTime + when;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  shoot() { if (this.rate('shoot', 0.09)) this.tone('square', 1500, 700, 0.05, 0.025); }
  laser() { if (this.rate('laser', 0.07)) this.tone('sawtooth', 2400, 900, 0.07, 0.03); }
  scatter() { if (this.rate('scatter', 0.2)) { this.tone('triangle', 900, 300, 0.12, 0.08); this.noise(0.08, 0.05, 5000, 1500); } }
  bubbleShot() { if (this.rate('bub', 0.3)) { this.tone('sine', 300, 900, 0.18, 0.14); this.tone('sine', 600, 1800, 0.12, 0.05, 0.03); } }
  zap() { if (this.rate('zap', 0.12)) { this.noise(0.16, 0.12, 9000, 2500, 4, 0, 'bandpass'); this.tone('sawtooth', 120, 60, 0.15, 0.05); } }
  hit() { if (this.rate('hit', 0.05)) this.tone('square', 320, 180, 0.04, 0.04); }
  bossHit() { if (this.rate('bhit', 0.07)) { this.tone('triangle', 180, 90, 0.08, 0.1); this.noise(0.06, 0.06, 3000, 800); } }
  pop() { this.tone('sine', 700, 1400, 0.09, 0.12); this.noise(0.06, 0.05, 6000, 2000, 1, 0, 'highpass'); }

  explode(big = false) {
    if (!this.rate(big ? 'exB' : 'ex', 0.06)) return;
    this.noise(big ? 1.6 : 0.55, big ? 0.6 : 0.3, big ? 2400 : 3000, 60, 0.7);
    this.tone('sine', big ? 110 : 160, 30, big ? 1.2 : 0.4, big ? 0.55 : 0.3);
  }

  shipLost() {
    this.noise(1.8, 0.55, 2600, 50, 0.7);
    this.tone('sine', 120, 28, 1.4, 0.5);
    [523.25, 415.3, 349.23, 261.63].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.32, 0.09, 0.35 + i * 0.2));
  }

  respawn() {
    this.tone('sine', 220, 880, 0.6, 0.1);
    this.noise(0.6, 0.12, 300, 4000, 1, 0, 'bandpass');
  }

  lowHealth() { this.tone('square', 880, 880, 0.09, 0.05); this.tone('square', 660, 660, 0.09, 0.05, 0.13); }

  hurt() { this.tone('sawtooth', 400, 80, 0.35, 0.18); this.noise(0.3, 0.2, 1500, 200); }

  collect() {
    this.tone('sine', 660, 1320, 0.12, 0.16);
    this.tone('triangle', 990, 1980, 0.18, 0.08, 0.05);
  }

  wordValid() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => { this.tone('triangle', f, f, 0.5, 0.12, i * 0.07); this.tone('sine', f * 2, f * 2, 0.4, 0.04, i * 0.07); });
    this.noise(0.9, 0.12, 400, 9000, 0.8, 0.1, 'bandpass');
  }

  wordInvalid() {
    this.tone('sine', 440, 392, 0.25, 0.1);
    this.tone('sine', 349, 330, 0.35, 0.1, 0.18);
  }

  token() {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tone('sine', f, f, 0.3, 0.09, i * 0.05));
  }

  missile() {
    this.noise(0.22, 0.07, 2400, 500, 1.2, 0, 'bandpass');
    this.tone('triangle', 420, 180, 0.16, 0.035);
  }

  /** Power capsule: a bright rising arpeggio. */
  powerUp() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone('square', f, f, 0.12, 0.05, i * 0.07));
  }

  reward() {
    [392, 523.25, 659.25].forEach((f) => this.tone('triangle', f, f * 1.002, 0.6, 0.08));
  }

  warning() {
    for (let i = 0; i < 3; i++) { this.tone('sawtooth', 220, 180, 0.42, 0.1, i * 0.55); this.tone('square', 110, 90, 0.42, 0.05, i * 0.55); }
  }

  roar() {
    this.noise(1.6, 0.35, 300, 80, 2);
    this.tone('sawtooth', 70, 40, 1.5, 0.2);
    this.tone('sawtooth', 105, 55, 1.4, 0.12, 0.1);
  }

  // --- the volcano
  /** Something is coming up through the rock: the warning before an eruption or a worm. */
  rumble(dur = 1.3) { if (this.rate('rumble', 0.6)) { this.noise(dur, 0.3, 90, 240, 1.2); this.tone('sine', 38, 52, dur, 0.3); } }
  erupt() { if (this.rate('erupt', 0.3)) { this.noise(1.0, 0.4, 1800, 120, 0.8); this.tone('sine', 90, 30, 0.7, 0.4); } }
  /** Rock breaking open around something huge. */
  wormBurst() { this.noise(0.7, 0.42, 1400, 90, 0.8); this.tone('sine', 85, 32, 0.6, 0.4); this.tone('sawtooth', 62, 130, 0.8, 0.12, 0.05); this.tone('sawtooth', 140, 58, 0.7, 0.09, 0.35); }
  /** The long roar of the dragon's fire. */
  fireBreath(dur: number) { this.noise(dur, 0.5, 700, 1500, 0.7); this.noise(dur * 0.9, 0.22, 3000, 1200, 1.2, 0.05, 'bandpass'); this.tone('sawtooth', 58, 44, dur, 0.16); }

  // --- the blackout fight
  /** The lights die: everything winds down, and the music goes under for a while. */
  powerDown(hush = 4) {
    this.tone('sawtooth', 420, 28, 1.5, 0.16);
    this.tone('square', 210, 22, 1.7, 0.08, 0.05);
    this.noise(1.2, 0.16, 5000, 80, 0.8);
    const t = this.ctx.currentTime, g = this.music.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.03, t + 0.3, 0.4);
    g.setTargetAtTime(0.32, t + hush, 0.3);
  }
  heartbeat(vol = 0.5) { this.tone('sine', 62, 34, 0.2, vol); this.tone('sine', 54, 30, 0.24, vol * 0.75, 0.24); }
  /** The lure wakes: a small glassy shimmer, the warning before the light. */
  lureTell() { [1244.5, 1661.2, 1864.7].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.5, 0.035, i * 0.09)); }
  lampOn() { this.tone('sine', 70, 40, 0.5, 0.35); this.noise(0.35, 0.16, 900, 7000, 1.5, 0, 'bandpass'); this.tone('triangle', 932, 930, 0.7, 0.05); }
  lampOff() { this.tone('square', 900, 40, 0.13, 0.06); this.noise(0.1, 0.12, 4000, 200); }
  chomp() { this.noise(0.09, 0.5, 5000, 300, 1); this.tone('square', 170, 40, 0.16, 0.25); this.tone('sine', 90, 28, 0.5, 0.5, 0.02); }

  charge(dur: number) { this.tone('sawtooth', 80, 900, dur, 0.06); }
  beam() { this.noise(0.9, 0.3, 1200, 300, 3, 0, 'bandpass'); this.tone('sawtooth', 90, 70, 0.9, 0.15); }

  warp() {
    this.noise(3.0, 0.25, 200, 6000, 1.2, 0, 'bandpass');
    this.tone('sine', 60, 600, 3.0, 0.12);
  }

  // ---------------------------------------------------------------- music
  /** A small generative synth loop: pad, bass pulse, arpeggio. Intensity adds drums. */
  startMusic() {
    if (this.musicOn) return;
    this.musicOn = true;
    this.nextNote = this.ctx.currentTime + 0.1;
    const tick = () => {
      if (!this.musicOn) return;
      while (this.nextNote < this.ctx.currentTime + 0.25) {
        this.scheduleStep(this.step, this.nextNote);
        this.step++;
        this.nextNote += 60 / 112 / 4;
      }
      setTimeout(tick, 60);
    };
    tick();
  }

  private scheduleStep(s: number, t: number) {
    const bar = Math.floor(s / 16) % 4;
    const roots = [55, 43.65, 49, 41.2];        // A1, F1, G1, E1 — A minor-ish journey
    const root = roots[bar];
    const when = t - this.ctx.currentTime;
    const i = s % 16;
    if (i % 2 === 0) this.tone('sawtooth', root * 2, root * 2, 0.16, 0.05, when, this.music);
    if (i === 0) {
      for (const m of [2, 3, 4.5]) this.tone('triangle', root * m * 2, root * m * 2, 2.0, 0.018, when, this.music);
    }
    const arp = [4, 6, 8, 6, 9, 8, 6, 4.5];
    if (i % 2 === 1 || this.intensity > 0.5) this.tone('square', root * arp[(s >> 1) % 8] * 2, root * arp[(s >> 1) % 8] * 2, 0.09, 0.012, when, this.music);
    if (this.intensity > 0.3) {
      if (i % 4 === 0) this.tone('sine', 120, 40, 0.18, 0.22 * this.intensity, when, this.music);
      if (i % 8 === 4) this.noise(0.12, 0.08 * this.intensity, 6000, 2000, 1, when, 'highpass');
    }
  }
}
