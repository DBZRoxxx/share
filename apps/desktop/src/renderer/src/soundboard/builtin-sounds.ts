import { isBuiltinSoundId, type PortalSound } from '@share/shared/soundboard'

/**
 * The painel's default sounds, in every Portal (like Discord's airhorn and
 * friends). None of them is a file: each is a small recipe the app renders
 * with WebAudio the first time it plays, so there is nothing to download,
 * no license to follow, and every computer makes exactly the same sound
 * (the "random" parts use a fixed seed).
 */

export interface BuiltinSound {
  /** `share:<name>`: what goes over the data channel. */
  id: string
  name: string
  emoji: string
  /** How loud it plays, 0–1, after every default sound is leveled to the same peak. */
  volume: number
  /** Length of the recording, in seconds. */
  seconds: number
  draw: (s: Synth) => void
}

/** Anything the painel plays: a sound of the Portal or a default one. */
export type BoardSound = PortalSound | BuiltinSound

export const isBuiltin = (sound: BoardSound): sound is BuiltinSound => isBuiltinSoundId(sound.id)

const RATE = 44_100
/** Every default sound is scaled so its loudest sample reaches this. */
const PEAK = 0.89
const NOISE_SECONDS = 2

/** A small seeded PRNG (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Note names → Hz, for readability below. */
const hz = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12)
const N = {
  G2: hz(-26),
  Bb2: hz(-23),
  Fs2: hz(-27),
  E3: hz(-17),
  F3: hz(-16),
  Fs3: hz(-15),
  G3: hz(-14),
  A3: hz(-12),
  Bb3: hz(-11),
  Cs4: hz(-8),
  D4: hz(-7),
  F4: hz(-4),
  Bb4: hz(1),
  C6: hz(15),
  C7: hz(27),
  E7: hz(31),
}

/** Helpers to write the recipes in a few lines each. */
export class Synth {
  private noiseBuffer: AudioBuffer | null = null

  constructor(
    readonly ctx: OfflineAudioContext,
    readonly out: AudioNode,
    readonly random: () => number,
  ) {}

  /** A gain node, silent until scheduled. */
  gain(dest: AudioNode = this.out, value = 0): GainNode {
    const g = this.ctx.createGain()
    g.gain.value = value
    g.connect(dest)
    return g
  }

  osc(type: OscillatorType, freq: number, t0: number, t1: number, dest: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(freq, t0)
    o.connect(dest)
    o.start(t0)
    o.stop(t1)
    return o
  }

  filter(type: BiquadFilterType, freq: number, dest: AudioNode = this.out, Q = 1) {
    const f = this.ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    f.Q.value = Q
    f.connect(dest)
    return f
  }

  /** White noise from `t0` to `t1`. */
  noise(t0: number, t1: number, dest: AudioNode): AudioBufferSourceNode {
    if (!this.noiseBuffer) {
      this.noiseBuffer = this.ctx.createBuffer(1, NOISE_SECONDS * RATE, RATE)
      const data = this.noiseBuffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = this.random() * 2 - 1
    }
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    src.connect(dest)
    src.start(t0, this.random() * (NOISE_SECONDS - 0.5))
    src.stop(t1)
    return src
  }

  /** A gain that rises to `peak` in `attack` s at `t`, then dies away over about `decay` s. */
  pluck(t: number, peak: number, attack: number, decay: number, dest: AudioNode = this.out) {
    const g = this.gain(dest)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(peak, t + attack)
    g.gain.setTargetAtTime(0, t + attack, decay / 5)
    return g
  }

  /** A gain held at `peak` for `length` s from `t`. */
  hold(
    t: number,
    peak: number,
    length: number,
    dest: AudioNode = this.out,
    attack = 0.01,
    release = 0.05,
  ) {
    const g = this.gain(dest)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(peak, t + attack)
    g.gain.setValueAtTime(peak, t + length)
    g.gain.linearRampToValueAtTime(0, t + length + release)
    return g
  }

  /** A slow oscillator moving `targets` by the returned gain (0 until scheduled). */
  lfo(freq: number, t0: number, t1: number, targets: AudioParam[]): GainNode {
    const o = this.ctx.createOscillator()
    o.frequency.value = freq
    const depth = this.ctx.createGain()
    depth.gain.value = 0
    o.connect(depth)
    for (const p of targets) depth.connect(p)
    o.start(t0)
    o.stop(t1)
    return depth
  }

  /** Soft clipping (a bit of grit for horns). */
  drive(amount: number, dest: AudioNode = this.out): WaveShaperNode {
    const w = this.ctx.createWaveShaper()
    const curve = new Float32Array(1024)
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1
      curve[i] = Math.tanh(amount * x) / Math.tanh(amount)
    }
    w.curve = curve
    w.oversample = '2x'
    w.connect(dest)
    return w
  }

  /** A struck bell: inharmonic partials, the high ones dying first. */
  bell(t: number, freq: number, level: number, decay: number) {
    const partials: [ratio: number, gain: number, decay: number][] = [
      [1, 1, 1],
      [2.01, 0.45, 0.7],
      [2.76, 0.35, 0.5],
      [4.07, 0.2, 0.3],
      [5.43, 0.12, 0.2],
    ]
    for (const [ratio, gain, d] of partials) {
      const g = this.pluck(t, level * gain, 0.002, decay * d)
      this.osc('sine', freq * ratio, t, t + decay * d + 0.05, g)
    }
  }

  /** A drum: a sine falling in pitch, with a little click of noise on top. */
  drum(t: number, from: number, to: number, level: number, decay: number) {
    const g = this.pluck(t, level, 0.002, decay)
    const o = this.osc('sine', from, t, t + decay + 0.05, g)
    o.frequency.exponentialRampToValueAtTime(to, t + 0.12)
    const click = this.pluck(t, level * 0.5, 0.001, 0.03, this.filter('bandpass', 2500))
    this.noise(t, t + 0.05, click)
  }

  /** A crash/ride: metallic squares and hissing noise, both high-passed. */
  cymbal(t: number, level: number, decay: number) {
    const metal = this.pluck(t, level * 0.35, 0.002, decay * 0.8, this.filter('highpass', 6500))
    for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) {
      this.osc('square', f * 1.7, t, t + decay, metal)
    }
    const hiss = this.pluck(t, level, 0.002, decay, this.filter('highpass', 7000))
    this.noise(t, t + decay, hiss)
  }

  /** A snare hit. */
  snare(t: number, level: number) {
    const body = this.filter('highpass', 600, this.filter('bandpass', 2500, this.out, 0.8))
    this.noise(t, t + 0.18, this.pluck(t, level, 0.001, 0.14, body))
    this.osc('triangle', 210, t, t + 0.1, this.pluck(t, level * 0.4, 0.001, 0.06))
  }

  /**
   * A brassy chord from `t` for `length` s: detuned saws through a filter
   * that opens on the attack.
   */
  brass(t: number, notes: number[], level: number, length: number, release = 0.08) {
    const f = this.filter('lowpass', 500, this.out, 1.4)
    f.frequency.setValueAtTime(500, t)
    f.frequency.exponentialRampToValueAtTime(3200, t + 0.06)
    f.frequency.exponentialRampToValueAtTime(1500, t + Math.max(0.1, length))
    const g = this.hold(t, level, length, f, 0.015, release)
    const oscs: OscillatorNode[] = []
    for (const n of notes) {
      for (const detune of [-7, 7]) {
        const o = this.osc('sawtooth', n, t, t + length + release + 0.02, g)
        o.detune.value = detune
        oscs.push(o)
      }
    }
    return oscs
  }
}

function airhorn(s: Synth) {
  const chain = s.drive(2.5, s.filter('lowpass', 3400, s.filter('peaking', 1400, s.out)))
  const blasts: [number, number][] = [
    [0, 0.15],
    [0.22, 0.15],
    [0.44, 1.05],
  ]
  for (const [t, len] of blasts) {
    const g = s.hold(t, 0.45, len, chain, 0.012, 0.06)
    for (const [f, level] of [
      [392, 1],
      [394.5, 1],
      [588, 0.45],
    ] as const) {
      const o = s.osc('sawtooth', f * 0.88, t, t + len + 0.1, s.gain(g, level))
      o.frequency.exponentialRampToValueAtTime(f, t + 0.05)
    }
  }
}

function rimshot(s: Synth) {
  s.drum(0, 210, 120, 0.9, 0.32)
  s.drum(0.2, 150, 85, 0.9, 0.4)
  s.drum(0.48, 120, 50, 0.8, 0.3)
  s.snare(0.48, 0.4)
  s.cymbal(0.48, 0.55, 1.3)
}

function applause(s: Synth) {
  const end = 3
  // The crowd as a whole…
  const wash = s.gain(s.filter('bandpass', 1800, s.out, 0.6))
  wash.gain.setValueAtTime(0, 0)
  wash.gain.linearRampToValueAtTime(0.12, 0.4)
  wash.gain.setValueAtTime(0.12, 2.1)
  wash.gain.linearRampToValueAtTime(0, end)
  s.noise(0, end, wash)
  // …and the claps you hear one by one.
  const density = (t: number) => (t < 0.4 ? t / 0.4 : t < 2.1 ? 1 : Math.max(0, (end - t) / 0.9))
  let made = 0
  while (made < 120) {
    const t = s.random() * end
    if (s.random() > density(t)) continue
    made++
    const band = s.filter('bandpass', 800 + s.random() * 1600, s.out, 1.2 + s.random())
    s.noise(t, t + 0.1, s.pluck(t, 0.4 + s.random() * 0.6, 0.001, 0.05 + s.random() * 0.04, band))
  }
}

function crickets(s: Synth) {
  const cricket = (freq: number, start: number, period: number, chirps: number, level: number) => {
    const am = s.gain()
    s.osc('sine', freq, 0, start + period * chirps, am)
    for (let k = 0; k < chirps; k++) {
      for (let p = 0; p < 3; p++) {
        const t = start + k * period + p * 0.035
        am.gain.setValueAtTime(0, t)
        am.gain.linearRampToValueAtTime(level, t + 0.004)
        am.gain.linearRampToValueAtTime(0, t + 0.022)
      }
    }
  }
  cricket(4700, 0.1, 0.55, 5, 0.5)
  cricket(5150, 0.38, 0.62, 4, 0.3)
}

function sadTrombone(s: Synth) {
  const notes = [N.G3, N.Fs3, N.F3, N.E3]
  const step = 0.42
  const lastAt = step * 3
  const filter = s.filter('lowpass', 350, s.out, 6)
  const g = s.gain(filter)
  const oscs = [-8, 8].map((detune) => {
    const o = s.osc('sawtooth', notes[0]!, 0, lastAt + 1.5, g)
    o.detune.value = detune
    return o
  })
  notes.forEach((f, i) => {
    const t = i * step
    const last = i === notes.length - 1
    const len = last ? 1.4 : 0.36
    for (const o of oscs) {
      o.frequency.setValueAtTime(f, t)
      if (last) o.frequency.exponentialRampToValueAtTime(f * 0.97, t + len)
    }
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.5, t + 0.04)
    g.gain.setValueAtTime(0.5, t + len - 0.08)
    g.gain.linearRampToValueAtTime(0, t + len)
    filter.frequency.setValueAtTime(350, t)
    filter.frequency.exponentialRampToValueAtTime(1600, t + 0.12)
    filter.frequency.exponentialRampToValueAtTime(700, t + len)
  })
  // The long last note wobbles: vibrato, and the mute opening and closing.
  const end = lastAt + 1.5
  const vibrato = s.lfo(
    5,
    0,
    end,
    oscs.map((o) => o.frequency),
  )
  const wah = s.lfo(5, 0, end, [filter.frequency])
  vibrato.gain.setValueAtTime(0, lastAt + 0.2)
  vibrato.gain.linearRampToValueAtTime(5, lastAt + 0.6)
  wah.gain.setValueAtTime(0, lastAt + 0.2)
  wah.gain.linearRampToValueAtTime(350, lastAt + 0.6)
}

function tada(s: Synth) {
  const chord = [N.Bb2, N.Bb3, N.D4, N.F4, N.Bb4]
  s.brass(0, chord, 0.22, 0.11, 0.04)
  const oscs = s.brass(0.2, chord, 0.22, 1.25, 0.45)
  // Vibrato on the held chord.
  const depth = s.lfo(
    5.5,
    0,
    2,
    oscs.map((o) => o.detune),
  )
  depth.gain.setValueAtTime(0, 0.5)
  depth.gain.linearRampToValueAtTime(12, 0.9)
  s.cymbal(0.2, 0.25, 1.2)
}

function suspense(s: Synth) {
  const minor = [N.G2, N.G3, N.Bb3, N.D4]
  const lower = [N.Fs2, N.Fs3, N.A3, N.Cs4]
  s.brass(0, minor, 0.2, 0.24, 0.06)
  s.drum(0, 90, 45, 0.7, 0.4)
  s.brass(0.36, minor, 0.2, 0.24, 0.06)
  s.drum(0.36, 90, 45, 0.7, 0.4)
  s.brass(0.75, lower, 0.22, 1.5, 0.5)
  s.drum(0.75, 80, 38, 1, 1)
}

function drumRoll(s: Synth) {
  const end = 2.3
  let t = 0
  let i = 0
  while (t < end) {
    const progress = t / end
    const accent = i % 2 === 0 ? 1 : 0.85
    s.snare(t, (0.15 + 0.45 * progress) * accent * (0.9 + s.random() * 0.2))
    t += 0.075 - 0.027 * progress
    i++
  }
  s.drum(2.35, 110, 45, 0.6, 0.45)
  s.snare(2.35, 0.5)
  s.cymbal(2.35, 0.4, 1)
}

function buzzer(s: Synth) {
  const g = s.hold(0, 0.35, 0.85, s.filter('lowpass', 2200), 0.01, 0.08)
  s.osc('square', 150, 0, 1, g)
  s.osc('square', 157, 0, 1, g)
  s.osc('sawtooth', 75, 0, 1, s.gain(g, 0.6))
}

function ding(s: Synth) {
  s.bell(0, N.C6, 0.5, 2)
}

function cashRegister(s: Synth) {
  const clack = s.filter('bandpass', 3000, s.out, 2)
  s.noise(0, 0.12, s.pluck(0, 0.6, 0.002, 0.08, clack))
  s.noise(0.05, 0.15, s.pluck(0.05, 0.35, 0.002, 0.06, clack))
  s.osc('sine', 90, 0, 0.2, s.pluck(0, 0.4, 0.002, 0.15))
  s.bell(0.12, N.C7, 0.35, 1.2)
  s.bell(0.2, N.E7, 0.35, 1.3)
}

function boing(s: Synth) {
  const g = s.pluck(0, 0.6, 0.005, 0.9, s.filter('lowpass', 3000))
  const o = s.osc('triangle', 180, 0, 1, g)
  o.frequency.exponentialRampToValueAtTime(330, 0.06)
  o.frequency.linearRampToValueAtTime(300, 0.9)
  const spring = s.lfo(16, 0, 1, [o.frequency])
  spring.gain.setValueAtTime(120, 0.04)
  spring.gain.exponentialRampToValueAtTime(2, 0.9)
}

function laser(s: Synth) {
  for (const t of [0, 0.25]) {
    const g = s.pluck(t, 0.5, 0.002, 0.22, s.filter('lowpass', 5000))
    for (const [type, f] of [
      ['square', 1800],
      ['sawtooth', 1830],
    ] as const) {
      const o = s.osc(type, f, t, t + 0.3, g)
      o.frequency.exponentialRampToValueAtTime(150, t + 0.2)
    }
  }
}

function whoosh(s: Synth) {
  const band = s.filter('bandpass', 250, s.out, 1.8)
  band.frequency.setValueAtTime(250, 0)
  band.frequency.exponentialRampToValueAtTime(2800, 0.45)
  band.frequency.exponentialRampToValueAtTime(600, 0.95)
  const g = s.gain(band)
  g.gain.setValueAtTime(0, 0)
  g.gain.linearRampToValueAtTime(0.7, 0.45)
  g.gain.linearRampToValueAtTime(0, 0.95)
  s.noise(0, 1, g)
}

export const BUILTIN_SOUNDS: readonly BuiltinSound[] = [
  { id: 'share:airhorn', name: 'Buzina', emoji: '📯', volume: 0.45, seconds: 1.7, draw: airhorn },
  { id: 'share:rimshot', name: 'Ba dum tss', emoji: '🥁', volume: 1, seconds: 1.9, draw: rimshot },
  { id: 'share:applause', name: 'Aplausos', emoji: '👏', volume: 1, seconds: 3.1, draw: applause },
  { id: 'share:crickets', name: 'Grilos', emoji: '🦗', volume: 0.6, seconds: 3, draw: crickets },
  {
    id: 'share:sad-trombone',
    name: 'Trombone triste',
    emoji: '🎺',
    volume: 0.65,
    seconds: 2.8,
    draw: sadTrombone,
  },
  { id: 'share:tada', name: 'Tadã!', emoji: '🎉', volume: 0.7, seconds: 2, draw: tada },
  {
    id: 'share:suspense',
    name: 'Suspense',
    emoji: '😱',
    volume: 0.85,
    seconds: 2.8,
    draw: suspense,
  },
  { id: 'share:drum-roll', name: 'Rufar', emoji: '🪘', volume: 1, seconds: 3.4, draw: drumRoll },
  { id: 'share:buzzer', name: 'Errou!', emoji: '❌', volume: 0.4, seconds: 1.1, draw: buzzer },
  { id: 'share:ding', name: 'Ding', emoji: '🔔', volume: 0.8, seconds: 2.1, draw: ding },
  {
    id: 'share:cash',
    name: 'Ka-ching',
    emoji: '💰',
    volume: 0.8,
    seconds: 1.6,
    draw: cashRegister,
  },
  { id: 'share:boing', name: 'Boing', emoji: '🌀', volume: 0.8, seconds: 1, draw: boing },
  { id: 'share:laser', name: 'Laser', emoji: '👾', volume: 0.6, seconds: 0.6, draw: laser },
  { id: 'share:whoosh', name: 'Whoosh', emoji: '💨', volume: 0.8, seconds: 1, draw: whoosh },
]

const byId = new Map(BUILTIN_SOUNDS.map((s) => [s.id, s]))

/** The default sound with this id (undefined for one a newer app version has). */
export const builtinSound = (id: string) => byId.get(id)

/** Renders a default sound, leveled to the common peak and faded at the very end. */
export async function renderBuiltin(sound: BuiltinSound): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil(sound.seconds * RATE), RATE)
  const out = ctx.createGain()
  out.connect(ctx.destination)
  sound.draw(new Synth(ctx, out, seeded(hash(sound.id))))
  const buffer = await ctx.startRendering()
  const data = buffer.getChannelData(0)
  let peak = 0
  for (const v of data) peak = Math.max(peak, Math.abs(v))
  const scale = peak > 0 ? PEAK / peak : 0
  const fade = Math.min(data.length, Math.round(RATE * 0.02))
  for (let i = 0; i < data.length; i++) {
    const left = data.length - i
    data[i] = data[i]! * scale * (left < fade ? left / fade : 1)
  }
  return buffer
}
