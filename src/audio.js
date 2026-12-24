// Generative ambience: a slow airy chord pad, a faint breathing water shimmer,
// sparse distant notes, and a chime per released lantern.
// Everything is synthesized with Web Audio; nothing is loaded.

const PENTATONIC = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

// Cmaj9 -> Am7 -> Fmaj7 -> G6, voiced high enough to avoid any low hum
const CHORDS = [
  [261.63, 329.63, 392.0, 587.33],
  [220.0, 329.63, 392.0, 523.25],
  [174.61, 261.63, 329.63, 440.0],
  [196.0, 293.66, 329.63, 493.88],
];
const CHORD_LEN = 9;

function pinkNoise(ctx, seconds) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029591;
    b1 = 0.985 * b1 + w * 0.032534;
    b2 = 0.95 * b2 + w * 0.048056;
    data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.5;
  }
  return buf;
}

function impulseResponse(ctx, seconds, decay) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buf.getChannelData(c);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function createAmbience() {
  let ctx = null;
  let master = null;
  let chimeBus = null;
  let padBus = null;
  let reverb = null;
  let on = false;
  let timers = [];
  let chordIdx = 0;

  function build() {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    reverb = ctx.createConvolver();
    reverb.buffer = impulseResponse(ctx, 4.5, 2.6);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.9;
    reverb.connect(reverbGain).connect(master);

    // water: faint high shimmer that swells and recedes, never a steady rumble
    const noise = ctx.createBufferSource();
    noise.buffer = pinkNoise(ctx, 8);
    noise.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const bp = ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = 3200;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.018;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.014;
    swell.connect(swellDepth).connect(waterGain.gain);
    noise.connect(hp).connect(bp).connect(waterGain);
    waterGain.connect(master);
    waterGain.connect(reverb);
    noise.start();
    swell.start();

    // pad bus: soft, mostly wet
    padBus = ctx.createGain();
    padBus.gain.value = 1;
    const padLp = ctx.createBiquadFilter();
    padLp.type = 'lowpass';
    padLp.frequency.value = 1600;
    padBus.connect(padLp);
    const padDry = ctx.createGain();
    padDry.gain.value = 0.35;
    padLp.connect(padDry).connect(master);
    padLp.connect(reverb);

    // chimes ring into a soft feedback echo
    chimeBus = ctx.createGain();
    chimeBus.gain.value = 0.5;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.42;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.42;
    const echoLp = ctx.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 2200;
    chimeBus.connect(master);
    chimeBus.connect(delay);
    delay.connect(echoLp).connect(feedback).connect(delay);
    echoLp.connect(master);
  }

  function playChord(when) {
    const chord = CHORDS[chordIdx % CHORDS.length];
    chordIdx++;
    const attack = 3.5;
    const release = 5;
    const end = when + CHORD_LEN + release;
    chord.forEach((f, n) => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(0.022, when + attack + n * 0.4);
      env.gain.setValueAtTime(0.022, when + CHORD_LEN);
      env.gain.linearRampToValueAtTime(0, end);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (n / (chord.length - 1)) * 1.2 - 0.6;
      env.connect(pan).connect(padBus);
      for (const detune of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = detune;
        o.connect(env);
        o.start(when);
        o.stop(end + 0.1);
      }
    });
  }

  function playDistantNote(when) {
    const f = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)] * (Math.random() < 0.3 ? 2 : 1);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(0.03, when + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 4);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    o.connect(env).connect(pan);
    pan.connect(reverb);
    o.start(when);
    o.stop(when + 4.1);
  }

  function later(fn, seconds) {
    timers.push(setTimeout(fn, seconds * 1000));
  }

  function chordLoop() {
    if (!on) return;
    playChord(ctx.currentTime + 0.05);
    later(chordLoop, CHORD_LEN);
  }

  function noteLoop() {
    if (!on) return;
    playDistantNote(ctx.currentTime + 0.05);
    later(noteLoop, 3 + Math.random() * 6);
  }

  return {
    get on() {
      return on;
    },
    toggle() {
      if (!ctx) build();
      on = !on;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(on ? 0.9 : 0, now, on ? 1.2 : 0.3);
      timers.forEach(clearTimeout);
      timers = [];
      if (on) {
        ctx.resume();
        chordLoop();
        later(noteLoop, 2.5);
      }
      return on;
    },
    // pan: -1 (left) .. 1 (right)
    chime(pan = 0) {
      if (!on || !ctx) return;
      const now = ctx.currentTime;
      const note = PENTATONIC[Math.min(PENTATONIC.length - 1, Math.floor(((pan + 1) / 2) * PENTATONIC.length))];
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(0.12, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan)) * 0.7;
      env.connect(panner).connect(chimeBus);
      for (const [mult, amp] of [[1, 1], [2.01, 0.25], [3.98, 0.08]]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = note * mult;
        g.gain.value = amp;
        o.connect(g).connect(env);
        o.start(now);
        o.stop(now + 3.3);
      }
    },
  };
}
