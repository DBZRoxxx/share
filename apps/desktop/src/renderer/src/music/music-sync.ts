import {
  MUSIC_TICK_MS,
  TOPIC_MUSIC,
  currentItem,
  parseMusicMessage,
  type MusicCommand,
  type MusicMatch,
  type MusicMatchRequest,
  type MusicMessage,
  type MusicPlayback,
} from '@share/shared/music'
import { RoomEvent, type RemoteParticipant, type Room } from 'livekit-client'
import { toast } from 'sonner'
import {
  EMPTY_PLAYBACK,
  acceptsState,
  acceptsTick,
  advance,
  applyCommand,
  applyMatches,
  electHost,
  lostItems,
  songsToMatch,
} from './music-logic'
import type { Controllers } from './music-control'
import { localPosition, useMusic, type MusicSnapshot, type RoomMusic } from './music-store'

type WithoutVersion<M> = M extends unknown ? Omit<M, 'v'> : never
type Outgoing = WithoutVersion<MusicMessage>

/** Between tries when the videos of the next songs can't be looked up. */
const MATCH_RETRY_MS = 15_000
/** After this many failures in a row the room pauses instead of waiting in silence. */
const MATCH_TRIES = 3

/** At a mesa, how long the music plays on with no Mestre in the call to stop it. */
export const ALONE_MS = 2 * 60_000

export type MatchSongs = (songs: MusicMatchRequest['songs']) => Promise<MusicMatch[]>

/**
 * Keeps the room's music in step over LiveKit (topic `share.music`).
 *
 * One participant, the host, holds the truth: everyone sends it commands,
 * it applies them and sends the new state to all, plus a tick every few
 * seconds while playing so players can correct their drift. Newcomers say
 * hello and the host answers. When the host leaves, the participant with the
 * smallest identity takes over from its own copy, so the music never stops
 * because one person left.
 *
 * Songs from Spotify join the queue without a video. The host has them looked
 * up as their turn comes near, and tells the room with the state it sends.
 *
 * At a mesa only the Mestre commands (`controllers`): the host may be anyone,
 * but takes no one else's commands, and the others are not told what plays.
 */
export class MusicSync {
  private readonly cleanup: (() => void)[] = []
  private disposed = false
  private matching = false
  private matchFailures = 0
  private matchRetryAt = 0
  /** Since when none of those who control the music are in the call. */
  private aloneSince: number | null = null

  constructor(
    private readonly room: Room,
    private readonly matchSongs: MatchSongs,
    private readonly controllers: () => Controllers = () => 'everyone',
  ) {}

  /** Whether this person's commands count. */
  private controls(identity: string): boolean {
    const who = this.controllers()
    return who === 'everyone' || (who !== 'unknown' && who.includes(identity))
  }

  private get me() {
    return this.room.localParticipant.identity
  }

  private get state() {
    return useMusic.getState().room
  }

  private isHost(): boolean {
    return this.state?.host === this.me
  }

  start() {
    this.room.registerTextStreamHandler(TOPIC_MUSIC, (reader, { identity }) => {
      void reader.readAll().then((raw) => {
        const msg = parseMusicMessage(raw)
        if (msg && !this.disposed) this.receive(identity, msg)
      })
    })
    const onLeft = (p: RemoteParticipant) => this.onParticipantLeft(p.identity)
    // After a reconnect we may have missed changes: ask again.
    const onReconnected = () => this.send({ t: 'hello' })
    this.room.on(RoomEvent.ParticipantDisconnected, onLeft)
    this.room.on(RoomEvent.Reconnected, onReconnected)
    const timer = setInterval(() => this.tick(), MUSIC_TICK_MS)
    this.cleanup.push(
      () => this.room.unregisterTextStreamHandler(TOPIC_MUSIC),
      () => this.room.off(RoomEvent.ParticipantDisconnected, onLeft),
      () => this.room.off(RoomEvent.Reconnected, onReconnected),
      () => clearInterval(timer),
    )
    this.send({ t: 'hello' })
  }

  dispose() {
    this.disposed = true
    for (const fn of this.cleanup) fn()
  }

  /** Something someone here pressed: the host applies it, everyone else asks the host. */
  command(cmd: MusicCommand) {
    if (!this.controls(this.me)) return
    const s = this.state
    if (!s || this.isHost() || !this.room.remoteParticipants.has(s.host)) {
      this.applyAsHost(cmd)
    } else {
      this.send({ t: 'cmd', cmd }, [s.host])
    }
  }

  /**
   * Picks the music back up from where this app left it (before an update or
   * a dropped connection), unless someone in the room already has it.
   */
  restore(snapshot: MusicSnapshot) {
    if (this.disposed || this.state) return
    const playback = advance(snapshot.playback, (Date.now() - snapshot.savedAt) / 1000)
    if (currentItem(playback)) this.publish(playback, 1)
  }

  /** The local player finished `videoId`. */
  ended(videoId: string) {
    this.ensureHost()
    const item = this.state ? currentItem(this.state) : undefined
    if (this.isHost() && item?.videoId === videoId) this.applyAsHost({ op: 'next', from: item.id })
  }

  /** The local player can't play `videoId`: say so, and the host moves on. */
  failed(videoId: string | null, message: string) {
    const item = this.state ? currentItem(this.state) : undefined
    if (!item?.videoId || (videoId && item.videoId !== videoId)) return
    this.ensureHost()
    if (this.controls(this.me)) {
      toast.error(message, { id: `music-error-${item.id}`, description: item.title })
    }
    if (!this.isHost()) return
    // Repeating, it would fail again every round (and forever, with nothing else to play).
    this.applyAsHost(
      this.state?.repeat ? { op: 'remove', itemId: item.id } : { op: 'next', from: item.id },
    )
  }

  private send(msg: Outgoing, to?: string[]) {
    if (this.disposed) return
    if (!to && this.room.remoteParticipants.size === 0) return
    this.room.localParticipant
      .sendText(JSON.stringify({ v: 1, ...msg }), {
        topic: TOPIC_MUSIC,
        ...(to ? { destinationIdentities: to } : {}),
      })
      .catch((error: unknown) => console.warn('[music] send failed', error))
  }

  private stateMessage(s: RoomMusic): Outgoing {
    return {
      t: 'state',
      rev: s.rev,
      host: s.host,
      queue: s.queue,
      index: s.index,
      playing: s.playing,
      positionS: s.positionS,
      shuffle: s.shuffle,
      repeat: s.repeat,
    }
  }

  private applyAsHost(cmd: MusicCommand) {
    const known = this.state
    const base: RoomMusic = known ?? { ...EMPTY_PLAYBACK, rev: 0, host: this.me }
    const next = applyCommand(base, cmd, localPosition())
    if (!next) return
    // Someone acted: try again now if the last searches had failed.
    this.matchFailures = 0
    this.matchRetryAt = 0
    this.publish(next, base.rev + 1)
  }

  /** Becomes (or stays) host with `playback` and tells the room. */
  private publish(playback: MusicPlayback, rev: number) {
    const s: RoomMusic = { ...playback, rev, host: this.me }
    this.adopt(s)
    this.send(this.stateMessage(s))
    void this.matchNext()
  }

  /** Host only: finds the videos of the current song and the next ones. */
  private async matchNext() {
    if (this.disposed || this.matching || Date.now() < this.matchRetryAt) return
    const s = this.state
    if (!s || !this.isHost()) return
    const items = songsToMatch(s)
    if (!items.length || (this.matchFailures >= MATCH_TRIES && !s.playing)) return

    this.matching = true
    const found = new Map<string, MusicMatch>()
    try {
      const matches = await this.matchSongs(
        items.map(({ title, channel, durationS, spotifyId }) => ({
          title,
          channel,
          durationS,
          ...(spotifyId ? { spotifyId } : {}),
        })),
      )
      items.forEach((item, i) => {
        const match = matches[i]
        if (match) found.set(item.id, match)
      })
    } catch (error) {
      console.warn('[music] match failed', error)
    } finally {
      this.matching = false
    }

    // The room may have moved on, or have another host, by now.
    const now = this.state
    if (this.disposed || !now || !this.isHost()) return
    const current = currentItem(now)
    const told = this.controls(this.me)
    if (told && current && found.get(current.id)?.status === 'missing') {
      toast.error('Não achamos essa música no YouTube', { description: current.title })
    }
    if ([...found.values()].some((m) => m.status !== 'retry')) this.matchFailures = 0
    else {
      this.matchFailures++
      this.matchRetryAt = Date.now() + MATCH_RETRY_MS
    }
    const next = applyMatches(now, found, localPosition())
    if (next) this.publish(next, now.rev + 1)
    else if (this.matchFailures >= MATCH_TRIES && current && !current.videoId && now.playing) {
      if (told) {
        toast.error('Não foi possível procurar a próxima música no YouTube', {
          description: 'A música foi pausada. Aperte tocar para tentar de novo.',
        })
      }
      this.publish({ ...now, playing: false }, now.rev + 1)
    } else void this.matchNext()
  }

  private adopt(s: RoomMusic) {
    const before = this.state
    useMusic.setState((m) => ({ room: s, syncedAt: Date.now(), syncSeq: m.syncSeq + 1 }))
    this.announce(before, s)
  }

  /** "X started the music" when something starts in a quiet room (not for every song). */
  private announce(before: RoomMusic | null, after: RoomMusic) {
    const was = before ? currentItem(before) : undefined
    const now = currentItem(after)
    // Joining a room mid-song isn't news; only a song that just started is.
    if (was || !now || now.addedBy === this.me || after.positionS > 5) return
    if (!this.controls(this.me)) return
    toast(
      now.mode === 'video'
        ? `${now.addedByName} abriu uma watch party`
        : `${now.addedByName} começou a tocar música`,
      { description: now.title },
    )
  }

  private receive(sender: string, msg: MusicMessage) {
    const s = this.state
    switch (msg.t) {
      case 'hello':
        if (s && this.isHost()) this.send(this.stateMessage(s), [sender])
        return
      case 'cmd':
        if (!this.controls(sender)) return
        // At a mesa the host would not take it from us: it is done here.
        if (!s || this.isHost() || this.controllers() !== 'everyone') this.applyAsHost(msg.cmd)
        // Sent to us by someone with an old idea of who hosts: pass it on.
        else if (s.host !== sender && this.room.remoteParticipants.has(s.host)) {
          this.send({ t: 'cmd', cmd: msg.cmd }, [s.host])
        } else this.applyAsHost(msg.cmd)
        return
      case 'state': {
        if (!acceptsState(s, msg, sender)) return
        const lost = s && s.host === this.me && msg.host !== this.me ? lostItems(s, msg) : []
        const { t: _t, v: _v, ...next } = msg
        this.adopt(next)
        // Two people started music at once and the other one won: keep ours in their queue.
        if (lost.length) this.send({ t: 'cmd', cmd: { op: 'add', items: lost } }, [msg.host])
        return
      }
      case 'tick':
        if (!s || !acceptsTick(s, msg, sender)) return
        if (currentItem(s)?.id !== msg.itemId) return
        useMusic.setState((m) => ({
          room: { ...s, playing: msg.playing, positionS: msg.positionS },
          syncedAt: Date.now(),
          syncSeq: m.syncSeq + 1,
        }))
        return
    }
  }

  private tick() {
    this.ensureHost()
    void this.matchNext()
    this.pauseAlone()
    const s = this.state
    const item = s ? currentItem(s) : undefined
    // Without its video yet, there is no position to tell.
    if (!s || !item?.videoId || !s.playing || !this.isHost()) return
    const positionS = localPosition()
    // A player that never reported the end (it didn't load, say) mustn't stall the queue.
    if (item.durationS > 0 && positionS > item.durationS + 5) {
      this.applyAsHost({ op: 'next', from: item.id })
      return
    }
    // Our own position is the reference: no drift check for us.
    useMusic.setState({ room: { ...s, positionS }, syncedAt: Date.now() })
    this.send({ t: 'tick', rev: s.rev, host: s.host, itemId: item.id, playing: true, positionS })
  }

  /** With no Mestre in the call nobody could stop the music: after a while, it pauses. */
  private pauseAlone() {
    const who = this.controllers()
    const here = (id: string) => id === this.me || this.room.remoteParticipants.has(id)
    if (who === 'everyone' || who === 'unknown' || who.some(here)) {
      this.aloneSince = null
      return
    }
    this.aloneSince ??= Date.now()
    if (!this.state?.playing || !this.isHost() || Date.now() - this.aloneSince < ALONE_MS) return
    this.applyAsHost({ op: 'pause', positionS: localPosition() })
  }

  /**
   * The host is gone but we never heard it leave (say, it left while we were
   * reconnecting): whoever is still here picks up, even if that's only us.
   */
  private ensureHost() {
    const s = this.state
    if (!s || s.host === this.me || this.room.remoteParticipants.has(s.host)) return
    this.onParticipantLeft(s.host)
  }

  private onParticipantLeft(identity: string) {
    const s = this.state
    if (!s || s.host !== identity) return
    const host = electHost([this.me, ...this.room.remoteParticipants.keys()])
    if (host !== this.me) return
    // Carry on from where our own player is.
    this.publish({ ...s, positionS: localPosition() }, s.rev + 1)
  }
}
