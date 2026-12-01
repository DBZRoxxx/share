import { vttOpSchema } from '@share/shared/vtt'
import type { Room } from 'livekit-client'
import { useEffect } from 'react'
import { z } from 'zod'
import { setVttBroadcast, useVtt, type VttMessage } from '@/stores/vtt'

/**
 * The VTT's fast path over LiveKit (topic `share.vtt`): operations reach the
 * others in the call at once, and tokens being dragged slide on their screens.
 * The server stays the truth: its version replaces these when it arrives.
 */

export const TOPIC_VTT = 'share.vtt'
/** A dragged token that stops moving fades out of others' screens after this. */
const GHOST_TTL_MS = 3000
/** A ruler with no news for this long is dropped. */
const RULER_TTL_MS = 10_000

const point = z.object({ x: z.number().finite(), y: z.number().finite() })
const color = z.string().regex(/^#[0-9a-f]{6}$/i)

const messageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('ops'), sceneId: z.string(), ops: z.array(vttOpSchema).max(1000) }),
  z.object({
    t: z.literal('drag'),
    sceneId: z.string(),
    id: z.string(),
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  z.object({ t: z.literal('drop'), sceneId: z.string(), id: z.string() }),
  z.object({
    t: z.literal('face'),
    sceneId: z.string(),
    id: z.string(),
    r: z.number().finite().min(-360).max(360),
  }),
  z.object({
    t: z.literal('ruler'),
    sceneId: z.string(),
    points: z.array(point).max(100).nullable(),
    color: color,
  }),
  z.object({
    t: z.literal('ping'),
    sceneId: z.string(),
    x: z.number().finite(),
    y: z.number().finite(),
    color: color,
    pull: z.boolean().optional(),
  }),
])

export function useVttSync(room: Room, channelId: string) {
  useEffect(() => {
    const send = (message: VttMessage) => {
      if (room.remoteParticipants.size === 0) return
      room.localParticipant
        .sendText(JSON.stringify(message), { topic: TOPIC_VTT })
        .catch((error: unknown) => console.warn('[vtt] send failed', error))
    }
    setVttBroadcast(channelId, send)
    try {
      room.registerTextStreamHandler(TOPIC_VTT, (reader, { identity }) => {
        void reader.readAll().then((raw) => {
          let parsed: unknown
          try {
            parsed = JSON.parse(raw)
          } catch {
            return
          }
          const msg = messageSchema.safeParse(parsed)
          if (!msg.success) return
          receive(identity, msg.data)
        })
      })
    } catch (error) {
      // Another board in this call already listens.
      console.warn('[vtt] text stream handler', error)
    }
    const sweep = setInterval(() => {
      const { ghosts, setGhost } = useVtt.getState()
      const now = Date.now()
      for (const [sceneId, byId] of Object.entries(ghosts)) {
        for (const [id, ghost] of Object.entries(byId)) {
          if (now - ghost.at > GHOST_TTL_MS) setGhost(sceneId, id, null)
        }
      }
      // A ruler left behind (someone dropped from the call mid-measure) goes away.
      const { rulers, setRuler } = useVtt.getState()
      for (const [sceneId, byUser] of Object.entries(rulers)) {
        for (const [userId, ruler] of Object.entries(byUser)) {
          if (now - ruler.at > RULER_TTL_MS) setRuler(sceneId, userId, null)
        }
      }
    }, 1000)
    return () => {
      setVttBroadcast(channelId, null)
      clearInterval(sweep)
      try {
        room.unregisterTextStreamHandler(TOPIC_VTT)
      } catch {
        // Already gone with the room.
      }
    }
  }, [room, channelId])
}

function receive(identity: string, msg: z.infer<typeof messageSchema>) {
  const vtt = useVtt.getState()
  switch (msg.t) {
    case 'ops':
      vtt.applyRemote(msg.sceneId, identity, msg.ops)
      for (const op of msg.ops) {
        vtt.setGhost(msg.sceneId, op.type === 'delete' ? op.id : op.item.id, null)
      }
      return
    case 'drag':
      vtt.setGhost(msg.sceneId, msg.id, { x: msg.x, y: msg.y, at: Date.now() })
      return
    case 'drop':
      vtt.setGhost(msg.sceneId, msg.id, null)
      return
    case 'face': {
      const ghost = vtt.ghosts[msg.sceneId]?.[msg.id]
      vtt.setGhost(msg.sceneId, msg.id, { ...ghost, r: msg.r, at: Date.now() })
      return
    }
    case 'ruler':
      vtt.setRuler(
        msg.sceneId,
        identity,
        msg.points ? { points: msg.points, color: msg.color, at: Date.now() } : null,
      )
      return
    case 'ping':
      vtt.addPing(msg.sceneId, {
        x: msg.x,
        y: msg.y,
        color: msg.color,
        pull: !!msg.pull,
        at: Date.now(),
      })
  }
}
