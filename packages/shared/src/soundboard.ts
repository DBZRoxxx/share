import { z } from 'zod'

/**
 * Painel de sons (soundboard): short sounds that belong to a Portal and that
 * anyone in one of its calls plays for everyone, like Discord's. Nothing is
 * mixed into anyone's microphone: pressing a sound tells the room over
 * LiveKit (topic `share.soundboard`) and every app plays it itself, from the
 * Portal's private Blob store. Besides the Portal's own sounds, every painel
 * has the app's default sounds (ids `share:<name>`), made by the app itself.
 *
 * Import it as `@share/shared/soundboard`. Like `./music`, it stays out of the
 * package index so changing it never touches the desktop app's shell hash.
 */

export const TOPIC_SOUNDBOARD = 'share.soundboard'

/** What the store keeps; the app maps other spellings (audio/x-wav, .m4a…) to these. */
export const SOUND_TYPES = [
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  'audio/flac',
] as const
export type SoundType = (typeof SOUND_TYPES)[number]

export const SOUND_MAX_BYTES = 2 * 1024 * 1024
export const SOUND_MAX_MS = 10_000
export const SOUND_NAME_MAX = 32
export const SOUNDS_PER_PORTAL = 60

/** Sounds one person may start in a row before having to wait… */
export const SOUND_BURST = 3
/** …for the oldest of them to be this old. */
export const SOUND_BURST_WINDOW_MS = 5_000

export interface PortalSound {
  id: string
  portalId: string
  name: string
  /** One emoji shown on the button, or null. */
  emoji: string | null
  /** How loud the sound plays for everyone, 0–1 (set by who added it). */
  volume: number
  durationMs: number
  contentType: string
  bytes: number
  createdBy: string | null
  createdAt: string
}

/** `GET /api/portals/<pid>/sounds` */
export interface SoundsResponse {
  sounds: PortalSound[]
}

/** `GET /api/portals/<pid>/sounds/urls?ids=…`: signed URLs, by sound id. */
export interface SoundUrlsResponse {
  urls: Record<string, string>
  /** Epoch ms when the URLs stop working. */
  expiresAt: number
}

const uuid = z.string().uuid()

/** Ids of the app's default sounds, the same in every Portal: `share:airhorn`. */
export const BUILTIN_SOUND_PREFIX = 'share:'
const builtinSoundId = z.string().regex(/^share:[a-z0-9-]{1,32}$/)

/** A default sound of the app (not stored anywhere: every app makes it). */
export const isBuiltinSoundId = (id: string) => builtinSoundId.safeParse(id).success

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** A single emoji (flags, skin tones and ZWJ sequences included). */
export function isSingleEmoji(value: string): boolean {
  const graphemes = [...segmenter.segment(value)]
  return graphemes.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value)
}

export const soundNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao som.')
  .max(SOUND_NAME_MAX, `Use até ${SOUND_NAME_MAX} caracteres.`)

export const soundEmojiSchema = z
  .string()
  .trim()
  .max(32)
  .refine(isSingleEmoji, 'Escolha um emoji.')
  .nullable()

export const soundVolumeSchema = z.number().min(0).max(1)

/** `POST /api/portals/<pid>/sounds`: an uploaded file becomes a sound of the Portal. */
export const soundCreateSchema = z.object({
  id: uuid,
  name: soundNameSchema,
  emoji: soundEmojiSchema.default(null),
  volume: soundVolumeSchema.default(1),
  durationMs: z.number().int().min(1).max(SOUND_MAX_MS, 'O som passa do tempo máximo.'),
  pathname: z.string().min(1).max(400),
})
export type SoundCreate = z.input<typeof soundCreateSchema>

/** `PATCH /api/portals/<pid>/sounds/<sid>` */
export const soundUpdateSchema = z
  .object({
    name: soundNameSchema,
    emoji: soundEmojiSchema,
    volume: soundVolumeSchema,
  })
  .partial()
  .refine((u) => Object.keys(u).length > 0, 'Nada para mudar.')
export type SoundUpdate = z.infer<typeof soundUpdateSchema>

/** Where a sound is uploaded: `sounds/<portal>/<sound id>/<file name>`. */
export const soundPath = (portalId: string, soundId: string, fileName: string) =>
  `sounds/${portalId}/${soundId}/${fileName.replace(/[^\w.\- ()]+/g, '_').slice(-80) || 'som'}`

const BY_EXTENSION: Record<string, SoundType> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  weba: 'audio/webm',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/mp4',
  flac: 'audio/flac',
}

const BY_TYPE: Record<string, SoundType> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/ogg': 'audio/ogg',
  'audio/opus': 'audio/ogg',
  'audio/wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/webm': 'audio/webm',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/aac': 'audio/mp4',
  'audio/flac': 'audio/flac',
  'audio/x-flac': 'audio/flac',
}

/** The type a file is stored as, from what the OS says or its extension; null if it isn't a sound we take. */
export function soundTypeOf(fileName: string, type: string): SoundType | null {
  const known = BY_TYPE[type.toLowerCase().split(';')[0]!.trim()]
  if (known) return known
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase()
  return (ext && BY_EXTENSION[ext]) || null
}

/* ------------------------------ Data channel ----------------------------- */

const soundboardPlaySchema = z.object({
  v: z.literal(1),
  t: z.literal('play'),
  portalId: uuid,
  /** A sound of the Portal, or one of the app's default sounds. */
  soundId: z.union([uuid, builtinSoundId]),
})

export const soundboardMessageSchema = z.discriminatedUnion('t', [soundboardPlaySchema])
export type SoundboardMessage = z.infer<typeof soundboardMessageSchema>

export function parseSoundboardMessage(raw: string): SoundboardMessage | null {
  try {
    const parsed = soundboardMessageSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * At most `burst` events per key within `windowMs`: keeps one person (or a
 * stuck key) from flooding the call. The sender checks it before sending and
 * every receiver checks it again, so a modified app can't get around it.
 */
export function createBurstGate(burst = SOUND_BURST, windowMs = SOUND_BURST_WINDOW_MS) {
  const recent = new Map<string, number[]>()
  return {
    /** Records the event and says whether it may go through. */
    take(key: string, now = Date.now()): boolean {
      const times = (recent.get(key) ?? []).filter((t) => now - t < windowMs)
      if (times.length >= burst) {
        recent.set(key, times)
        return false
      }
      times.push(now)
      recent.set(key, times)
      return true
    },
    /** Milliseconds until `key` may go again (0 when it may now). */
    wait(key: string, now = Date.now()): number {
      const times = (recent.get(key) ?? []).filter((t) => now - t < windowMs)
      return times.length < burst ? 0 : windowMs - (now - times[0]!)
    },
  }
}
