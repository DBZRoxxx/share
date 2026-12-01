import { SOUND_MAX_MS, type PortalSound } from '@share/shared/soundboard'
import { soundApi } from '@/lib/sound-api'
import { audioContext } from '@/lib/sounds'
import { usePrefs } from '@/stores/prefs'
import { isBuiltin, renderBuiltin, type BoardSound } from './builtin-sounds'
import { useSoundFx } from './sound-store'

/**
 * Plays the painel's sounds on this computer, with WebAudio on the output
 * device chosen in the settings. Files are downloaded once per session and
 * kept as they came (small); the decoded audio (much bigger) is kept only
 * for the sounds played last. The default sounds are rendered here the
 * first time and kept (a few seconds of mono each).
 */

/** Signed URLs stop working at some point: ask again a bit before. */
const URL_MARGIN_MS = 10 * 60_000
const DECODED_KEEP = 16
const PREFETCH_PARALLEL = 2

const urls = new Map<string, { url: string; expiresAt: number }>()
const files = new Map<string, Promise<ArrayBuffer>>()
/** Most recently played last. */
const decoded = new Map<string, AudioBuffer>()
const builtins = new Map<string, Promise<AudioBuffer>>()
const active = new Set<AudioBufferSourceNode>()

async function urlOf(sound: PortalSound, siblings: PortalSound[] = []): Promise<string> {
  const known = urls.get(sound.id)
  if (known && known.expiresAt - Date.now() > URL_MARGIN_MS) return known.url
  // One request signs every sound of the Portal that needs it.
  const ids = [
    sound.id,
    ...siblings
      .filter((s) => s.id !== sound.id && s.portalId === sound.portalId)
      .filter((s) => {
        const u = urls.get(s.id)
        return !u || u.expiresAt - Date.now() <= URL_MARGIN_MS
      })
      .map((s) => s.id),
  ]
  const res = await soundApi.urls(sound.portalId, ids)
  for (const [id, url] of Object.entries(res.urls)) urls.set(id, { url, expiresAt: res.expiresAt })
  const url = res.urls[sound.id]
  if (!url) throw new Error('Este som não existe mais.')
  return url
}

function fileOf(sound: PortalSound, siblings?: PortalSound[]): Promise<ArrayBuffer> {
  let file = files.get(sound.id)
  if (!file) {
    file = (async () => {
      const res = await fetch(await urlOf(sound, siblings))
      if (!res.ok) throw new Error(`Não deu para baixar o som (${res.status}).`)
      return res.arrayBuffer()
    })()
    files.set(sound.id, file)
    // A failure is not kept: the next play tries again.
    file.catch(() => files.delete(sound.id))
  }
  return file
}

/** The sound, ready to play. */
export async function soundBuffer(sound: BoardSound): Promise<AudioBuffer> {
  if (isBuiltin(sound)) {
    let rendered = builtins.get(sound.id)
    if (!rendered) {
      rendered = renderBuiltin(sound)
      builtins.set(sound.id, rendered)
      rendered.catch(() => builtins.delete(sound.id))
    }
    return rendered
  }
  const hit = decoded.get(sound.id)
  if (hit) {
    decoded.delete(sound.id)
    decoded.set(sound.id, hit)
    return hit
  }
  const [ac, file] = await Promise.all([audioContext(), fileOf(sound)])
  // decodeAudioData takes the bytes over: give it a copy.
  const buffer = await ac.decodeAudioData(file.slice(0))
  decoded.set(sound.id, buffer)
  while (decoded.size > DECODED_KEEP) decoded.delete(decoded.keys().next().value!)
  return buffer
}

/** Downloads the Portal's sounds in the background, so the first play is instant. */
export async function prefetchSounds(sounds: PortalSound[]) {
  const queue = sounds.filter((s) => !files.has(s.id))
  if (!queue.length) return
  // One request signs them all before the downloads start.
  if (!(await urlOf(queue[0]!, queue).catch(() => null))) return
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      await fileOf(s, sounds).catch(() => undefined)
    }
  }
  await Promise.all(Array.from({ length: PREFETCH_PARALLEL }, worker))
}

/** Forgets what was kept of a sound (it was deleted or replaced). */
export function forgetSound(soundId: string) {
  if (useSoundFx.getState().previewing === soundId) stopPreview()
  urls.delete(soundId)
  files.delete(soundId)
  decoded.delete(soundId)
}

/** How loud the painel plays here: the sound's own volume × the user's painel and output volumes. */
export function soundGain(volume: number): number {
  const { soundboard, audio } = usePrefs.getState()
  return volume * soundboard.volume * audio.outputVolume
}

interface PlayOptions {
  /** Where to start, in seconds. */
  offset?: number
  /** How much to play, in seconds (never more than the maximum length). */
  seconds?: number
  onEnded?: () => void
}

/** Plays decoded audio now, cut at the maximum length. */
export async function playBuffer(
  buffer: AudioBuffer,
  gain: number,
  { offset = 0, seconds = SOUND_MAX_MS / 1000, onEnded }: PlayOptions = {},
): Promise<AudioBufferSourceNode> {
  const ac = await audioContext()
  const source = ac.createBufferSource()
  source.buffer = buffer
  const level = ac.createGain()
  level.gain.value = gain
  source.connect(level).connect(ac.destination)
  active.add(source)
  useSoundFx.setState({ playing: active.size })
  source.onended = () => {
    active.delete(source)
    level.disconnect()
    useSoundFx.setState({ playing: active.size })
    onEnded?.()
  }
  source.start(0, offset)
  source.stop(ac.currentTime + Math.min(seconds, SOUND_MAX_MS / 1000))
  return source
}

/** Plays a sound of the painel on this computer. */
export async function playBoardSound(sound: BoardSound, volume = sound.volume): Promise<void> {
  const buffer = await soundBuffer(sound)
  await playBuffer(buffer, soundGain(volume))
}

/* -------------------------------- Preview -------------------------------- */

/** Bumped by every preview started or stopped: a slower one that loses the race doesn't play. */
let previewTurn = 0
let previewSource: AudioBufferSourceNode | null = null

/** Stops "Ouvir só para mim". */
export function stopPreview() {
  previewTurn++
  try {
    previewSource?.stop()
  } catch {
    // Already stopped.
  }
  previewSource = null
  if (useSoundFx.getState().previewing !== null) useSoundFx.setState({ previewing: null })
}

/**
 * Plays audio only here, as the one preview: the previous preview stops.
 * `key` is what `useSoundFx.previewing` shows meanwhile.
 */
export async function previewBuffer(
  key: string,
  buffer: AudioBuffer | Promise<AudioBuffer>,
  gain: number,
  options: Omit<PlayOptions, 'onEnded'> = {},
): Promise<void> {
  stopPreview()
  const turn = previewTurn
  useSoundFx.setState({ previewing: key })
  const ended = () => {
    if (turn !== previewTurn) return
    previewSource = null
    useSoundFx.setState({ previewing: null })
  }
  try {
    const ready = await buffer
    if (turn !== previewTurn) return
    const source = await playBuffer(ready, gain, { ...options, onEnded: ended })
    if (turn === previewTurn) previewSource = source
    else source.stop()
  } catch (error) {
    ended()
    throw error
  }
}

/** Plays a sound of the painel only here, at `volume` if given. */
export const previewBoardSound = (sound: BoardSound, volume = sound.volume) =>
  previewBuffer(sound.id, soundBuffer(sound), soundGain(volume))

/** Silences every painel sound playing here (only here). */
export function stopAllSounds() {
  for (const source of active) {
    try {
      source.stop()
    } catch {
      // Already stopped.
    }
  }
}

/** Decodes a file the user picked, to check it and hear it before sending. */
export async function decodeFile(file: Blob): Promise<AudioBuffer> {
  const ac = await audioContext()
  return ac.decodeAudioData(await file.arrayBuffer())
}
