import {
  applyOp,
  compact,
  mergeServer,
  view,
  WALL_IN_THE_WAY,
  type Items,
  type Pending,
  type VttItem,
  type VttOp,
  type VttScene,
} from '@share/shared/vtt'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { createTickets } from '@/lib/latest'
import { vttApi } from '@/lib/vtt-api'

/**
 * The VTT of the mesas, local first. For each scene the app keeps what the
 * server confirmed (`server`) and the user's own operations not yet answered
 * (`pending`); the screen shows the server state with the pending ones on top,
 * so every action shows at once. Pending operations go out in batches; the
 * server answers each one (applied or refused) and only refused ones are
 * undone. Others' changes arrive over LiveKit at once and from the server
 * (realtime hint, then a fetch of what is newer than `seq`).
 */

const FLUSH_MS = 50
const RETRY_MAX_MS = 30_000
/** Fetch a few seqs back: a write with a lower seq may land just after a higher one. */
const SEQ_OVERLAP = 8
/** A scene whose items did not load is tried again after these. */
const LOAD_RETRY_MS = [2000, 5000, 15_000]

export interface SceneItems {
  server: Items
  seq: number
  pending: Pending[]
  loaded: boolean
}

interface TableVtt {
  scenes: VttScene[] | null
  /** The scene on screen: the active one, or another one the Mestre is preparing. */
  viewing: string | null
}

/** Someone else's token on its way (their drag, before they drop it) or turning. */
export interface Ghost {
  x?: number
  y?: number
  /** Where it faces (degrees), while its owner turns it toward their cursor. */
  r?: number
  at: number
}

/** Sends a message to everyone in the call (set by VttSync while in a call). */
export type VttBroadcast = (message: VttMessage) => void

export type VttMessage =
  | { t: 'ops'; sceneId: string; ops: VttOp[]; hidden?: boolean }
  | { t: 'drag'; sceneId: string; id: string; x: number; y: number }
  | { t: 'drop'; sceneId: string; id: string }
  /** A token turning toward its owner's cursor (saved a moment later). */
  | { t: 'face'; sceneId: string; id: string; r: number }
  /** Someone measuring (null: done). */
  | { t: 'ruler'; sceneId: string; points: { x: number; y: number }[] | null; color: string }
  /** "Look here"; `pull` (the Mestre) moves everyone's view there. */
  | { t: 'ping'; sceneId: string; x: number; y: number; color: string; pull?: boolean }

export interface RemoteRuler {
  points: { x: number; y: number }[]
  color: string
  at: number
}

export interface Ping {
  x: number
  y: number
  color: string
  pull: boolean
  at: number
}

interface VttState {
  tables: Record<string, TableVtt>
  scenes: Record<string, SceneItems>
  ghosts: Record<string, Record<string, Ghost>>
  selection: Record<string, string[]>
  /** Others' rulers, by scene and person. */
  rulers: Record<string, Record<string, RemoteRuler>>
  /** Pings to show, by scene (the board takes them as they come). */
  pings: Record<string, Ping[]>
  /** Goes up each time the Mestre covers a scene with fog again. */
  fogResets: Record<string, number>

  loadScenes: (channelId: string) => Promise<void>
  onScenesEvent: (channelId: string) => void
  viewScene: (channelId: string, sceneId: string) => void
  setSceneLocal: (scene: VttScene) => void
  loadItems: (channelId: string, sceneId: string) => Promise<void>
  /** A realtime hint: the scene has changes up to `seq`. */
  onItemsEvent: (channelId: string, sceneId: string, seq: number) => void
  /** Local first: applies now, sends soon, tells the call at once. */
  commit: (channelId: string, sceneId: string, userId: string, ops: VttOp[]) => void
  /** Operations someone else made, heard over LiveKit (not confirmed yet). */
  applyRemote: (sceneId: string, userId: string, ops: VttOp[]) => void
  setGhost: (sceneId: string, id: string, ghost: Ghost | null) => void
  setRuler: (sceneId: string, userId: string, ruler: RemoteRuler | null) => void
  addPing: (sceneId: string, ping: Ping) => void
  onFogReset: (sceneId: string) => void
  select: (sceneId: string, ids: string[]) => void
  /** After a reconnect: catch up on every scene on screen. */
  resync: () => void
  /** Loads a mesa's scenes and items again (what the user may see changed). */
  reload: (channelId: string) => Promise<void>
}

const broadcasts = new Map<string, VttBroadcast>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const inflight = new Set<string>()
const backoff = new Map<string, number>()
const ticket = createTickets()
/** Newest seq heard of while a scene was still loading. */
const hinted = new Map<string, number>()

export function setVttBroadcast(channelId: string, send: VttBroadcast | null) {
  if (send) broadcasts.set(channelId, send)
  else broadcasts.delete(channelId)
}

/** Tells the call something that needs no server (a token being dragged). */
export function broadcastVtt(channelId: string, message: VttMessage) {
  broadcasts.get(channelId)?.(message)
}

const EMPTY: SceneItems = { server: new Map(), seq: 0, pending: [], loaded: false }

export const useVtt = create<VttState>()((set, get) => {
  const patchScene = (sceneId: string, patch: (s: SceneItems) => Partial<SceneItems>) =>
    set((state) => {
      const current = state.scenes[sceneId] ?? EMPTY
      return { scenes: { ...state.scenes, [sceneId]: { ...current, ...patch(current) } } }
    })

  const schedule = (channelId: string, sceneId: string, delay = FLUSH_MS) => {
    if (timers.has(sceneId)) return
    timers.set(
      sceneId,
      setTimeout(() => {
        timers.delete(sceneId)
        void flush(channelId, sceneId)
      }, delay),
    )
  }

  /** Fetches what changed after `after` and puts it over what is known. */
  const refresh = (channelId: string, sceneId: string, after: number) =>
    vttApi
      // From 0 the server sends the whole scene, without saying what is gone or hidden.
      .items(channelId, sceneId, after && Math.max(1, after - SEQ_OVERLAP))
      .then((res) =>
        patchScene(sceneId, (s) => ({
          server: mergeServer(s.server, res.items),
          seq: Math.max(s.seq, res.seq),
        })),
      )
      .catch((error: unknown) => console.warn('[vtt] items not refreshed', error))

  const loadItems = async (channelId: string, sceneId: string, attempt: number): Promise<void> => {
    const fresh = ticket(`items:${sceneId}`)
    try {
      const res = await vttApi.items(channelId, sceneId, 0)
      if (!fresh()) return
      patchScene(sceneId, (s) => ({
        server: mergeServer(new Map(), res.items),
        seq: res.seq,
        loaded: true,
        pending: s.pending,
      }))
      // Changed while it was loading.
      const heard = hinted.get(sceneId) ?? 0
      hinted.delete(sceneId)
      if (heard > res.seq) await refresh(channelId, sceneId, res.seq)
    } catch (error) {
      console.warn('[vtt] items not loaded', error)
      const wait = LOAD_RETRY_MS[attempt]
      if (wait === undefined || (error as { status?: number }).status === 404) return
      setTimeout(() => {
        const waiting =
          get().tables[channelId]?.viewing === sceneId && !get().scenes[sceneId]?.loaded
        if (waiting) void loadItems(channelId, sceneId, attempt + 1)
      }, wait)
    }
  }

  /** Sends every pending operation of a scene (collapsed per item) and settles the answers. */
  const flush = async (channelId: string, sceneId: string) => {
    if (inflight.has(sceneId)) return
    const snapshot = get().scenes[sceneId]?.pending ?? []
    if (!snapshot.length) return
    inflight.add(sceneId)
    const sent = new Set(snapshot.map((p) => p.op.opId))
    try {
      const res = await vttApi.ops(
        channelId,
        sceneId,
        compact(snapshot).map((p) => p.op),
      )
      backoff.delete(sceneId)
      const before = get().scenes[sceneId]?.seq ?? 0
      patchScene(sceneId, (s) => ({
        server: mergeServer(s.server, res.items),
        seq: Math.max(s.seq, res.seq),
        // Everything in the snapshot is answered (collapsed ones by their last one).
        pending: s.pending.filter((p) => !sent.has(p.op.opId)),
      }))
      // A wall in the way says nothing: the token going back shows it.
      const refused = res.rejected.find((r) => r.error !== WALL_IN_THE_WAY)
      if (refused) toast.error(refused.error)
      // Someone else wrote in between: their hint would now look old.
      if (res.seq > before + 1) void refresh(channelId, sceneId, before)
    } catch (error) {
      const status = (error as { status?: number }).status ?? 0
      if (status >= 400 && status < 500 && status !== 429) {
        // The batch itself was refused (not a network problem): drop it.
        patchScene(sceneId, (s) => ({ pending: s.pending.filter((p) => !sent.has(p.op.opId)) }))
        toast.error(error instanceof Error ? error.message : 'O mapa não aceitou essa mudança.')
      } else {
        const wait = Math.min(RETRY_MAX_MS, (backoff.get(sceneId) ?? 500) * 2)
        backoff.set(sceneId, wait)
        inflight.delete(sceneId)
        schedule(channelId, sceneId, wait)
        return
      }
    }
    inflight.delete(sceneId)
    if (get().scenes[sceneId]?.pending.length) schedule(channelId, sceneId)
  }

  return {
    tables: {},
    scenes: {},
    ghosts: {},
    selection: {},
    rulers: {},
    pings: {},
    fogResets: {},

    loadScenes: async (channelId) => {
      const fresh = ticket(`scenes:${channelId}`)
      try {
        const { scenes } = await vttApi.scenes(channelId)
        if (!fresh()) return
        set((state) => {
          const previous = state.tables[channelId]?.viewing
          const keep = previous && scenes.some((s) => s.id === previous) ? previous : null
          const viewing = keep ?? scenes.find((s) => s.active)?.id ?? null
          return { tables: { ...state.tables, [channelId]: { scenes, viewing } } }
        })
        const viewing = get().tables[channelId]?.viewing
        if (viewing && !get().scenes[viewing]?.loaded) void get().loadItems(channelId, viewing)
      } catch (error) {
        console.warn('[vtt] scenes not loaded', error)
      }
    },

    onScenesEvent: (channelId) => {
      if (get().tables[channelId]) void get().loadScenes(channelId)
    },

    viewScene: (channelId, sceneId) => {
      set((state) => ({
        tables: {
          ...state.tables,
          [channelId]: { scenes: state.tables[channelId]?.scenes ?? null, viewing: sceneId },
        },
      }))
      if (!get().scenes[sceneId]?.loaded) void get().loadItems(channelId, sceneId)
    },

    setSceneLocal: (scene) =>
      set((state) => {
        const table = state.tables[scene.channelId]
        if (!table?.scenes) return {}
        return {
          tables: {
            ...state.tables,
            [scene.channelId]: {
              ...table,
              scenes: table.scenes.map((s) => (s.id === scene.id ? scene : s)),
            },
          },
        }
      }),

    loadItems: (channelId, sceneId) => loadItems(channelId, sceneId, 0),

    onItemsEvent: (channelId, sceneId, seq) => {
      const scene = get().scenes[sceneId]
      if (!scene?.loaded) {
        hinted.set(sceneId, Math.max(seq, hinted.get(sceneId) ?? 0))
        return
      }
      if (seq > scene.seq) void refresh(channelId, sceneId, scene.seq)
    },

    commit: (channelId, sceneId, userId, ops) => {
      if (!ops.length) return
      patchScene(sceneId, (s) => ({
        pending: [...s.pending, ...ops.map((op) => ({ op, userId }))],
      }))
      // Others see it at once; what is hidden goes to nobody but the server.
      const visible = ops.filter((op) => op.type === 'delete' || !op.item.hidden)
      if (visible.length) broadcasts.get(channelId)?.({ t: 'ops', sceneId, ops: visible })
      schedule(channelId, sceneId)
    },

    applyRemote: (sceneId, userId, ops) =>
      patchScene(sceneId, (s) => {
        if (!s.loaded) return {}
        // Kept with their old seq: the server's version, when it comes, wins.
        let server = s.server
        for (const op of ops) server = applyOp(server, { op, userId })
        return { server }
      }),

    setGhost: (sceneId, id, ghost) =>
      set((state) => {
        const current = { ...(state.ghosts[sceneId] ?? {}) }
        if (ghost) current[id] = ghost
        else delete current[id]
        return { ghosts: { ...state.ghosts, [sceneId]: current } }
      }),

    setRuler: (sceneId, userId, ruler) =>
      set((state) => {
        const current = { ...(state.rulers[sceneId] ?? {}) }
        if (ruler) current[userId] = ruler
        else delete current[userId]
        return { rulers: { ...state.rulers, [sceneId]: current } }
      }),

    addPing: (sceneId, ping) =>
      set((state) => ({
        // The last few are enough: the board shows them as they arrive.
        pings: { ...state.pings, [sceneId]: [...(state.pings[sceneId] ?? []), ping].slice(-10) },
      })),

    onFogReset: (sceneId) =>
      set((state) => ({
        fogResets: { ...state.fogResets, [sceneId]: (state.fogResets[sceneId] ?? 0) + 1 },
      })),

    select: (sceneId, ids) =>
      set((state) => ({ selection: { ...state.selection, [sceneId]: ids } })),

    reload: async (channelId) => {
      set((state) => {
        const scenes = { ...state.scenes }
        for (const { id } of state.tables[channelId]?.scenes ?? []) {
          if (scenes[id]) scenes[id] = { ...scenes[id], loaded: false }
        }
        return { scenes }
      })
      await get().loadScenes(channelId)
    },

    resync: () => {
      for (const [channelId, table] of Object.entries(get().tables)) {
        const viewing = table.viewing
        // The others are fetched whole when someone looks at them again.
        set((state) => {
          const scenes = { ...state.scenes }
          for (const { id } of table.scenes ?? []) {
            if (id !== viewing && scenes[id]) scenes[id] = { ...scenes[id], loaded: false }
          }
          return { scenes }
        })
        void get().loadScenes(channelId)
        if (viewing && get().scenes[viewing]?.loaded) {
          get().onItemsEvent(channelId, viewing, Number.MAX_SAFE_INTEGER)
        }
      }
    },
  }
})

/** The items on screen for a scene: the server's, with the user's pending operations on top. */
export function useSceneItems(sceneId: string | null): Map<string, VttItem> {
  const scene = useVtt((s) => (sceneId ? s.scenes[sceneId] : undefined))
  return useMemo(() => (scene ? view(scene.server, scene.pending) : new Map()), [scene])
}

/** Whether the scene's items have arrived. */
export const useSceneLoaded = (sceneId: string | null) =>
  useVtt((s) => (sceneId ? !!s.scenes[sceneId]?.loaded : false))
