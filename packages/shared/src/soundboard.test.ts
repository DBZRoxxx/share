import { describe, expect, it } from 'vitest'
import {
  createBurstGate,
  isBuiltinSoundId,
  isSingleEmoji,
  parseSoundboardMessage,
  soundCreateSchema,
  soundPath,
  soundTypeOf,
  soundUpdateSchema,
} from './soundboard'

const PORTAL = '11111111-1111-4111-8111-111111111111'
const SOUND = '22222222-2222-4222-8222-222222222222'

describe('soundTypeOf', () => {
  it('maps the spellings browsers and Windows use', () => {
    expect(soundTypeOf('a.wav', 'audio/x-wav')).toBe('audio/wav')
    expect(soundTypeOf('a.wav', 'audio/wave')).toBe('audio/wav')
    expect(soundTypeOf('a.mp3', 'audio/mpeg')).toBe('audio/mpeg')
    expect(soundTypeOf('a.m4a', 'audio/x-m4a')).toBe('audio/mp4')
    expect(soundTypeOf('a.ogg', 'audio/ogg; codecs=opus')).toBe('audio/ogg')
  })

  it('falls back to the extension when the type is missing', () => {
    expect(soundTypeOf('Grito.MP3', '')).toBe('audio/mpeg')
    expect(soundTypeOf('voz.opus', '')).toBe('audio/ogg')
    expect(soundTypeOf('x.flac', 'application/octet-stream')).toBe('audio/flac')
  })

  it('refuses what is not a sound', () => {
    expect(soundTypeOf('foto.png', 'image/png')).toBeNull()
    expect(soundTypeOf('sem-extensao', '')).toBeNull()
    expect(soundTypeOf('video.mkv', 'video/x-matroska')).toBeNull()
  })
})

describe('isSingleEmoji', () => {
  it('takes one emoji, sequences included', () => {
    for (const e of ['🔥', '👍🏽', '🇧🇷', '👨‍👩‍👧', '❤️']) expect(isSingleEmoji(e), e).toBe(true)
  })

  it('refuses text and several emoji', () => {
    for (const e of ['a', '🔥🔥', 'ok', '', '1']) expect(isSingleEmoji(e), e).toBe(false)
  })
})

describe('schemas', () => {
  it('fills defaults when creating', () => {
    const parsed = soundCreateSchema.parse({
      id: SOUND,
      name: '  Ba dum tss ',
      durationMs: 1500,
      pathname: soundPath(PORTAL, SOUND, 'tss.mp3'),
    })
    expect(parsed).toMatchObject({ name: 'Ba dum tss', emoji: null, volume: 1 })
  })

  it('refuses sounds that are too long', () => {
    const result = soundCreateSchema.safeParse({
      id: SOUND,
      name: 'Longo',
      durationMs: 60_000,
      pathname: 'x',
    })
    expect(result.success).toBe(false)
  })

  it('needs something to update', () => {
    expect(soundUpdateSchema.safeParse({}).success).toBe(false)
    expect(soundUpdateSchema.safeParse({ emoji: null }).success).toBe(true)
    expect(soundUpdateSchema.safeParse({ volume: 2 }).success).toBe(false)
  })
})

describe('soundPath', () => {
  it('keeps the file name safe', () => {
    expect(soundPath(PORTAL, SOUND, '../../ç ão?.mp3')).toBe(
      `sounds/${PORTAL}/${SOUND}/.._.._ _o_.mp3`,
    )
  })
})

describe('parseSoundboardMessage', () => {
  it('reads a play', () => {
    const raw = JSON.stringify({ v: 1, t: 'play', portalId: PORTAL, soundId: SOUND })
    expect(parseSoundboardMessage(raw)).toEqual({
      v: 1,
      t: 'play',
      portalId: PORTAL,
      soundId: SOUND,
    })
  })

  it('reads a default sound of the app', () => {
    const raw = JSON.stringify({ v: 1, t: 'play', portalId: PORTAL, soundId: 'share:airhorn' })
    expect(parseSoundboardMessage(raw)?.soundId).toBe('share:airhorn')
  })

  it('ignores anything else', () => {
    expect(parseSoundboardMessage('nope')).toBeNull()
    for (const soundId of ['share:', 'share:Air Horn', 'other:airhorn', 'airhorn']) {
      expect(
        parseSoundboardMessage(JSON.stringify({ v: 1, t: 'play', portalId: PORTAL, soundId })),
      ).toBeNull()
    }
    expect(parseSoundboardMessage(JSON.stringify({ v: 2, t: 'play' }))).toBeNull()
    expect(
      parseSoundboardMessage(JSON.stringify({ v: 1, t: 'play', portalId: 'x', soundId: SOUND })),
    ).toBeNull()
  })
})

describe('isBuiltinSoundId', () => {
  it('tells default sounds from Portal sounds', () => {
    expect(isBuiltinSoundId('share:sad-trombone')).toBe(true)
    expect(isBuiltinSoundId(SOUND)).toBe(false)
    expect(isBuiltinSoundId('share:../x')).toBe(false)
  })
})

describe('createBurstGate', () => {
  it('lets a burst through, then makes the sender wait', () => {
    const gate = createBurstGate(3, 1000)
    expect(gate.take('a', 0)).toBe(true)
    expect(gate.take('a', 100)).toBe(true)
    expect(gate.take('a', 200)).toBe(true)
    expect(gate.take('a', 300)).toBe(false)
    expect(gate.wait('a', 300)).toBe(700)
    // Someone else is not held back.
    expect(gate.take('b', 300)).toBe(true)
    // The oldest one ages out.
    expect(gate.take('a', 1000)).toBe(true)
    expect(gate.take('a', 1050)).toBe(false)
  })
})
