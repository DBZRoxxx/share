import { useRoomContext } from '@livekit/components-react'
import { canRunTable, type TableDetail } from '@share/shared/table'
import {
  canDrag,
  canEdit,
  canUseDoor,
  moveBlocked,
  moveWalls,
  snapToken,
  tokenDataSchema,
  wallsOf,
  type TokenData,
  type VttItem,
  type VttOp,
  type VttViewer,
} from '@share/shared/vtt'
import {
  BrickWall,
  Images,
  Lamp,
  Layers,
  Loader2,
  LocateFixed,
  MousePointer2,
  PencilLine,
  Radar,
  Ruler,
  Shapes,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { Texture } from 'pixi.js'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useTableCharacters } from '@/stores/sheets'
import { broadcastVtt, useSceneItems, useSceneLoaded, useVtt, type Ghost } from '@/stores/vtt'
import { useVttAssets } from '@/stores/vtt-assets'
import { VttEngine, type VttTool } from './engine'
import { ItemMenu } from './item-menu'
import { LightMenu, WallMenu } from './map-menus'
import { Library, ASSET_DRAG_TYPE } from './library'
import { ScenesPanel } from './scenes-panel'
import { textureOf } from './textures'
import { TokenConfig } from './token-config'
import { PlayerTokenMenu, TokenMenu } from './token-menu'
import {
  DEFAULT_DRAW,
  DEFAULT_TEMPLATE,
  ToolOptions,
  WALL_KINDS,
  type ToolPrefs,
} from './tool-options'
import { vttApi } from '@/lib/vtt-api'
import { useVttSync } from './vtt-sync'

type Panel = 'library' | 'scenes' | null
type ToolKind = VttTool['kind']

/** A color per person, for their rulers and pings. */
export function personColor(userId: string): string {
  const palette = [
    '#e0a43a',
    '#4fc3f7',
    '#81c784',
    '#e57373',
    '#ba68c8',
    '#ffb74d',
    '#4db6ac',
    '#f06292',
  ]
  let h = 0
  for (const ch of userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return palette[h % palette.length]!
}

/**
 * The mesa's map (Fase 8): the scene everyone sees, drawn on the felt. The
 * Mestre prepares scenes and puts tokens on them; everyone moves their own
 * tokens, measures, draws, marks areas and pings. Every action shows at once
 * (local first) and reaches the others over LiveKit and the server.
 */
export function VttBoard({ table }: { table: TableDetail }) {
  const room = useRoomContext()
  const channelId = table.channelId
  const portalId = table.portalId
  const viewer = useMemo<VttViewer>(
    () => ({ userId: table.me?.userId ?? '', gm: canRunTable(table.me) }),
    [table.me],
  )
  useVttSync(room, channelId)

  const tableVtt = useVtt((s) => s.tables[channelId])
  const assets = useVttAssets((s) => s.byPortal[portalId])
  const [panel, setPanel] = useState<Panel>(null)
  const [toolKind, setToolKind] = useState<ToolKind>('select')
  const [prefs, setPrefs] = useState<ToolPrefs>({
    draw: DEFAULT_DRAW,
    template: DEFAULT_TEMPLATE,
    wall: 'wall',
  })
  /** The Mestre looking through one token's eyes (to check what a player sees). */
  const [viewAs, setViewAs] = useState<string | null>(null)

  useEffect(() => {
    void useVtt.getState().loadScenes(channelId)
    void useVttAssets.getState().load(portalId)
  }, [channelId, portalId])

  const tool = useMemo<VttTool>(() => {
    switch (toolKind) {
      case 'draw':
        return { kind: 'draw', shape: prefs.draw.shape, style: prefs.draw.style }
      case 'template':
        return { kind: 'template', ...prefs.template }
      case 'walls':
        return { kind: 'walls', preset: (WALL_KINDS[prefs.wall] ?? WALL_KINDS.wall).preset }
      default:
        return { kind: toolKind } as VttTool
    }
  }, [toolKind, prefs])

  // Tool shortcuts (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const map: Record<string, ToolKind> = {
        v: 'select',
        r: 'ruler',
        d: 'draw',
        a: 'template',
        p: 'ping',
        ...(viewer.gm ? { w: 'walls' as const, l: 'lights' as const } : {}),
      }
      const next = map[e.key.toLowerCase()]
      if (next) setToolKind(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewer.gm])

  const scene = tableVtt?.scenes?.find((s) => s.id === tableVtt.viewing) ?? null

  let content: ReactNode
  if (!tableVtt?.scenes) {
    content = (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="text-parchment/60 size-6 animate-spin" />
      </div>
    )
  } else if (!scene) {
    content = (
      <div className="text-parchment/70 flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <Layers className="size-8" />
        {viewer.gm ? (
          <>
            <p>Nenhum mapa na mesa ainda.</p>
            <button
              type="button"
              onClick={() => setPanel('library')}
              className="bg-accent text-accent-fg hover:bg-accent-hover rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Enviar um mapa
            </button>
          </>
        ) : (
          <p>O Mestre ainda não abriu um mapa.</p>
        )}
      </div>
    )
  } else {
    content = (
      <Board
        key={scene.id}
        channelId={channelId}
        portalId={portalId}
        sceneId={scene.id}
        viewer={viewer}
        table={table}
        tool={tool}
        viewAs={viewAs}
        onViewAs={setViewAs}
      />
    )
  }

  const tools: { kind: ToolKind; label: string; key: string; icon: ReactNode }[] = [
    { kind: 'select', label: 'Selecionar e mover', key: 'V', icon: <MousePointer2 /> },
    { kind: 'ruler', label: 'Régua', key: 'R', icon: <Ruler /> },
    { kind: 'draw', label: 'Desenhar', key: 'D', icon: <PencilLine /> },
    { kind: 'template', label: 'Áreas de efeito', key: 'A', icon: <Shapes /> },
    { kind: 'ping', label: 'Ping (ou Alt+clique, ou segurar o clique)', key: 'P', icon: <Radar /> },
    ...(viewer.gm
      ? [
          {
            kind: 'walls' as const,
            label: 'Paredes, portas e janelas',
            key: 'W',
            icon: <BrickWall />,
          },
          { kind: 'lights' as const, label: 'Luzes', key: 'L', icon: <Lamp /> },
        ]
      : []),
  ]

  return (
    <div className="absolute inset-1.5 overflow-hidden rounded-[18px] bg-[#14100c]">
      {content}
      <div className="absolute top-3 left-3 z-10 flex items-start gap-2">
        <div className="flex flex-col gap-1 rounded-xl bg-black/55 p-1 backdrop-blur">
          {tools.map((t) => (
            <ToolButton
              key={t.kind}
              label={t.label}
              shortcut={t.key}
              active={toolKind === t.kind}
              onClick={() => setToolKind(t.kind)}
            >
              {t.icon}
            </ToolButton>
          ))}
          <div className="mx-1 my-0.5 h-px bg-white/15" />
          <ToolButton
            label="Centralizar o mapa"
            onClick={() => window.dispatchEvent(new CustomEvent('vtt:fit'))}
          >
            <LocateFixed />
          </ToolButton>
          {viewer.gm && (
            <>
              <ToolButton
                label="Biblioteca de mapas e tokens"
                active={panel === 'library'}
                onClick={() => setPanel((p) => (p === 'library' ? null : 'library'))}
              >
                <Images />
              </ToolButton>
              <ToolButton
                label="Cenas"
                active={panel === 'scenes'}
                onClick={() => setPanel((p) => (p === 'scenes' ? null : 'scenes'))}
              >
                <Layers />
              </ToolButton>
            </>
          )}
        </div>
        {(toolKind === 'draw' ||
          toolKind === 'template' ||
          toolKind === 'walls' ||
          toolKind === 'lights') && (
          <ToolOptions
            kind={toolKind}
            prefs={prefs}
            scene={scene ?? undefined}
            onChange={setPrefs}
          />
        )}
      </div>
      {viewAs && (
        <button
          type="button"
          onClick={() => setViewAs(null)}
          className="bg-accent text-accent-fg absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-lg"
        >
          Vendo pelos olhos de um token · voltar a ver tudo
        </button>
      )}
      {viewer.gm && scene && !scene.active && (
        <div className="absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-black/65 px-3 py-1.5 text-xs text-white backdrop-blur">
          Preparando “{scene.name}”: os jogadores ainda veem a cena ativa.
        </div>
      )}
      {panel === 'library' && (
        <Library
          portalId={portalId}
          channelId={channelId}
          scene={scene}
          assets={assets ?? null}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'scenes' && tableVtt?.scenes && (
        <ScenesPanel
          channelId={channelId}
          scenes={tableVtt.scenes}
          viewing={tableVtt.viewing}
          assets={assets ?? []}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  )
}

function ToolButton({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string
  shortcut?: string
  active?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <Tooltip content={label} shortcut={shortcut} side="right">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'flex size-9 items-center justify-center rounded-lg transition-colors [&_svg]:size-4.5',
          active ? 'bg-accent text-accent-fg' : 'text-white/80 hover:bg-white/15 hover:text-white',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

/** A map that did not load is tried again after these. */
const MAP_RETRY_MS = [3000, 10_000]
const UNDO_MAX = 50

/** One scene on the canvas. */
function Board({
  channelId,
  portalId,
  sceneId,
  viewer,
  table,
  tool,
  viewAs,
  onViewAs,
}: {
  channelId: string
  portalId: string
  sceneId: string
  viewer: VttViewer
  table: TableDetail
  tool: VttTool
  viewAs: string | null
  onViewAs: (tokenId: string | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<VttEngine | null>(null)
  const loaded = useRef(new Map<string, Texture>())
  const undo = useRef<VttOp[][]>([])
  const seenPing = useRef(0)
  const [ready, setReady] = useState(false)
  const scene = useVtt((s) => s.tables[channelId]?.scenes?.find((x) => x.id === sceneId) ?? null)
  const items = useSceneItems(sceneId)
  const itemsLoaded = useSceneLoaded(sceneId)
  const selection = useVtt((s) => s.selection[sceneId] ?? EMPTY)
  const ghosts = useVtt((s) => s.ghosts[sceneId] ?? NO_GHOSTS)
  const rulers = useVtt((s) => s.rulers[sceneId] ?? NO_RULERS)
  const pings = useVtt((s) => s.pings[sceneId] ?? NO_PINGS)
  const fogResets = useVtt((s) => s.fogResets[sceneId] ?? 0)
  const assets = useVttAssets((s) => s.byPortal[portalId])
  const characters = useTableCharacters(channelId)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  /** The token whose settings dialog is open. */
  const [configuring, setConfiguring] = useState<string | null>(null)
  const [textAt, setTextAt] = useState<{ x: number; y: number; cx: number; cy: number } | null>(
    null,
  )
  const color = personColor(viewer.userId)

  const assetById = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a])), [assets])
  const latest = useRef({ items, viewer, scene, tool, color })
  useEffect(() => {
    latest.current = { items, viewer, scene, tool, color }
  }, [items, viewer, scene, tool, color])
  useEffect(() => {
    // Pings from before this scene opened are not shown again.
    seenPing.current = Date.now()
  }, [])

  /** Sends operations; `record` keeps their inverse for Ctrl+Z. */
  const commit = (ops: VttOp[], record = true) => {
    if (!ops.length) return
    if (record) {
      const current = latest.current.items
      const inverse: VttOp[] = []
      for (const op of [...ops].reverse()) {
        const id = op.type === 'delete' ? op.id : op.item.id
        const before = current.get(id)
        if (before) {
          inverse.push({
            type: 'upsert',
            opId: crypto.randomUUID(),
            item: toInput(before),
          })
        } else if (op.type === 'upsert') {
          inverse.push({ type: 'delete', opId: crypto.randomUUID(), id })
        }
      }
      undo.current = [...undo.current, inverse].slice(-UNDO_MAX)
    }
    useVtt.getState().commit(channelId, sceneId, viewer.userId, ops)
  }
  /**
   * Moves items, for everyone at once. Tokens do not go through walls; the
   * Mestre passes them holding Ctrl (`force`).
   */
  const moveTo = (moves: { id: string; x: number; y: number }[], force = false) => {
    const { items: now, viewer: me, scene: here } = latest.current
    const walls = force && me.gm ? [] : moveWalls(wallsOf(now.values()))
    const cell = here?.grid.size ?? 100
    const ops: VttOp[] = []
    let blocked = 0
    for (const m of moves) {
      const item = now.get(m.id)
      if (!item) continue
      if (item.kind === 'token' && walls.length) {
        const half = { x: (item.data.w * cell) / 2, y: (item.data.h * cell) / 2 }
        const from = { x: item.data.x + half.x, y: item.data.y + half.y }
        const to = { x: m.x + half.x, y: m.y + half.y }
        if (moveBlocked(from, to, walls)) {
          // It slides back to where it was, for everyone.
          blocked++
          broadcastVtt(channelId, { t: 'drop', sceneId, id: m.id })
          continue
        }
      }
      ops.push({
        type: 'upsert',
        opId: crypto.randomUUID(),
        item: toInput(item, { x: m.x, y: m.y }),
      })
      if (item.kind === 'token') broadcastVtt(channelId, { t: 'drop', sceneId, id: m.id })
    }
    if (blocked) {
      toast.error('Uma parede bloqueia o caminho.', {
        description: me.gm ? 'Segure Ctrl ao soltar para atravessar.' : undefined,
      })
    }
    if (ops.length) commit(ops)
  }

  /**
   * A token turning toward its owner's cursor: everyone in the call sees it
   * turn live; the rotation is saved once it settles (or every second).
   */
  const facing = useRef(
    new Map<string, { r: number; sentAt: number; save: number | null; first: number }>(),
  )
  const face = (id: string, r: number) => {
    const item = latest.current.items.get(id)
    if (item?.kind !== 'token') return
    const now = performance.now()
    const f = facing.current.get(id) ?? { r, sentAt: 0, save: null, first: now }
    f.r = r
    if (!item.hidden && now - f.sentAt > 50) {
      f.sentAt = now
      broadcastVtt(channelId, { t: 'face', sceneId, id, r })
    }
    const save = () => {
      const current = facing.current.get(id)
      facing.current.delete(id)
      const token = latest.current.items.get(id)
      if (!current || token?.kind !== 'token' || token.data.rotation === current.r) return
      commit(
        [
          {
            type: 'upsert',
            opId: crypto.randomUUID(),
            item: toInput(token, { rotation: current.r }),
          },
        ],
        false,
      )
    }
    if (f.save !== null) window.clearTimeout(f.save)
    // Settled for a moment, or turning for over a second: saved.
    f.save = now - f.first > 1000 ? null : window.setTimeout(save, 300)
    facing.current.set(id, f)
    if (f.save === null) save()
  }

  // The engine lives as long as this scene is on screen.
  useEffect(() => {
    const el = host.current
    if (!el) return
    const textures = loaded.current
    const instance = new VttEngine(
      el,
      {
        onMove: (moves, force) => moveTo(moves, force),
        onDragTick: (id, x, y) => broadcastVtt(channelId, { t: 'drag', sceneId, id, x, y }),
        onSelect: (ids) => useVtt.getState().select(sceneId, ids),
        onContext: (id, x, y) => {
          const item = id ? latest.current.items.get(id) : undefined
          if (!item) return
          const me = latest.current.viewer
          // Players open a small menu on their own tokens.
          const allowed =
            item.kind === 'token'
              ? me.gm || canDrag(me, item)
              : item.kind === 'wall' || item.kind === 'light'
                ? me.gm
                : canEdit(me, item)
          if (allowed) setMenu({ id: item.id, x, y })
        },
        onCreate: (created) =>
          commit([
            {
              type: 'upsert',
              opId: crypto.randomUUID(),
              item: { id: crypto.randomUUID(), hidden: false, ...created } as ItemInput,
            },
          ]),
        onText: (at, cx, cy) => setTextAt({ x: at.x, y: at.y, cx, cy }),
        onUpdate: (updates) => {
          const ops: VttOp[] = []
          for (const u of updates) {
            const item = latest.current.items.get(u.id)
            if (item)
              ops.push({ type: 'upsert', opId: crypto.randomUUID(), item: toInput(item, u.data) })
          }
          commit(ops)
        },
        onDoor: (id) => {
          const item = latest.current.items.get(id)
          if (item?.kind !== 'wall') return
          if (!canUseDoor(latest.current.viewer, item)) {
            toast.error(
              item.data.state === 'locked' ? 'A porta está trancada.' : 'Esta porta não abre.',
            )
            return
          }
          const next = item.data.state === 'open' ? 'closed' : 'open'
          commit([
            { type: 'upsert', opId: crypto.randomUUID(), item: toInput(item, { state: next }) },
          ])
        },
        onExplored: (image) => {
          vttApi.saveFog(channelId, sceneId, image).catch((error: unknown) => {
            console.warn('[vtt] fog not saved', error)
          })
        },
        onRuler: (points) =>
          broadcastVtt(channelId, { t: 'ruler', sceneId, points, color: latest.current.color }),
        onPing: (x, y, pull) => {
          const { color: mine, viewer: me } = latest.current
          instance.ping(x, y, mine)
          broadcastVtt(channelId, { t: 'ping', sceneId, x, y, color: mine, pull: pull && me.gm })
        },
        canDrag: (item) => canDrag(latest.current.viewer, item),
        onFace: (id, r) => face(id, r),
      },
      (assetId) => textures.get(assetId) ?? null,
    )
    engine.current = instance
    let alive = true
    void instance.init().then(() => {
      if (!alive) return
      instance.setTool(latest.current.tool)
      setReady(true)
      // What this person already explored of the scene.
      vttApi
        .fog(channelId, sceneId)
        .then(({ image }) => image && alive && instance.loadExplored(image))
        .catch(() => undefined)
    })
    const fit = () => instance.fit()
    window.addEventListener('vtt:fit', fit)
    return () => {
      alive = false
      window.removeEventListener('vtt:fit', fit)
      broadcastVtt(channelId, { t: 'ruler', sceneId, points: null, color: latest.current.color })
      instance.destroy()
      engine.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, sceneId])

  useEffect(() => {
    if (ready) engine.current?.setTool(tool)
  }, [ready, tool])
  useEffect(() => {
    if (ready) engine.current?.setViewer({ userId: viewer.userId, gm: viewer.gm, viewAs })
  }, [ready, viewer, viewAs])
  useEffect(() => {
    if (ready && fogResets > 0) engine.current?.clearExplored()
  }, [ready, fogResets])

  // The map. One sent after the mesa was opened is not in the library yet:
  // fetch it again, and a couple more times if it is still missing.
  const mapId = scene?.mapAssetId ?? null
  const mapAsset = mapId ? assetById.get(mapId) : undefined
  const mapMissing = !!mapId && !mapAsset
  useEffect(() => {
    if (!mapMissing) return
    const load = () => void useVttAssets.getState().load(portalId)
    const timers = [0, ...MAP_RETRY_MS].map((ms) => setTimeout(load, ms))
    return () => timers.forEach(clearTimeout)
  }, [mapMissing, mapId, portalId])
  useEffect(() => {
    if (!ready || !scene) return
    let alive = true
    const timers: ReturnType<typeof setTimeout>[] = []
    if (!mapAsset) {
      engine.current?.setScene(scene, null)
      return
    }
    const known = loaded.current.get(mapAsset.id)
    engine.current?.setScene(scene, known ?? null)
    if (!known) {
      const load = (retries: number[]) =>
        void textureOf(portalId, mapAsset).then((t) => {
          if (!alive) return
          if (!t) {
            const [wait, ...rest] = retries
            if (wait !== undefined) timers.push(setTimeout(() => load(rest), wait))
            return
          }
          loaded.current.set(mapAsset.id, t)
          engine.current?.setScene(latest.current.scene ?? scene, t)
        })
      load(MAP_RETRY_MS)
    }
    return () => {
      alive = false
      timers.forEach(clearTimeout)
    }
  }, [ready, scene, mapAsset, portalId])

  // Items, and token images as they arrive.
  useEffect(() => {
    if (!ready) return
    engine.current?.setItems(items.values(), selection, ghosts)
    for (const item of items.values()) {
      const assetId = item.kind === 'token' ? item.data.assetId : null
      if (!assetId || loaded.current.has(assetId)) continue
      const asset = assetById.get(assetId)
      void textureOf(portalId, {
        id: assetId,
        contentType: asset?.contentType ?? 'image/webp',
      }).then((t) => {
        if (!t || loaded.current.has(assetId)) return
        loaded.current.set(assetId, t)
        engine.current?.refreshTextures()
      })
    }
  }, [ready, items, selection, ghosts, assetById, portalId])

  // Life bars: a character's from its sheet (only its owner and the Mestre get it),
  // a monster's own one for the Mestre and the token's owners.
  useEffect(() => {
    if (!ready) return
    const byCharacter = new Map(characters.map((c) => [c.id, c.seat]))
    const bars = new Map<string, { value: number; max: number; color?: string }>()
    for (const item of items.values()) {
      if (item.kind !== 'token') continue
      const seat = item.data.characterId ? byCharacter.get(item.data.characterId) : null
      if (seat) bars.set(item.id, { value: seat.value, max: seat.max, color: seat.color })
      else if (item.data.bar && (viewer.gm || item.data.owners.includes(viewer.userId))) {
        bars.set(item.id, item.data.bar)
      }
    }
    engine.current?.setBars(bars)
  }, [ready, items, characters, viewer])

  // Others' rulers and pings.
  useEffect(() => {
    if (ready) engine.current?.setRemoteRulers(rulers)
  }, [ready, rulers])
  useEffect(() => {
    if (!ready) return
    for (const p of pings) {
      if (p.at <= seenPing.current) continue
      engine.current?.ping(p.x, p.y, p.color)
      if (p.pull) engine.current?.centerOn(p.x, p.y)
    }
    if (pings.length) seenPing.current = Math.max(seenPing.current, ...pings.map((p) => p.at))
  }, [ready, pings])

  // Dropping a token from the library onto the map (the Mestre).
  const onDrop = (e: React.DragEvent) => {
    const assetId = e.dataTransfer.getData(ASSET_DRAG_TYPE)
    if (!assetId || !viewer.gm || !scene || !engine.current) return
    e.preventDefault()
    const asset = assetById.get(assetId)
    const p = engine.current.toWorld(e.clientX, e.clientY)
    const size = scene.grid.size
    const at = snapToken(p.x - size / 2, p.y - size / 2, 1, 1, scene.grid)
    const id = crypto.randomUUID()
    commit([
      {
        type: 'upsert',
        opId: crypto.randomUUID(),
        item: {
          id,
          kind: 'token',
          hidden: false,
          data: tokenDataSchema.parse({
            assetId,
            name: asset?.name ?? '',
            x: at.x,
            y: at.y,
          }),
        },
      },
    ])
    useVtt.getState().select(sceneId, [id])
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)
    if (typing || !scene) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      const last = undo.current.pop()
      if (last) commit(last, false)
      return
    }
    const picked = selection.map((id) => items.get(id)).filter((i): i is VttItem => !!i)
    if (e.key === 'Escape') {
      useVtt.getState().select(sceneId, [])
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const removable = picked.filter((i) => (i.kind === 'token' ? viewer.gm : canEdit(viewer, i)))
      if (!removable.length) return
      e.preventDefault()
      commit(removable.map((i) => ({ type: 'delete', opId: crypto.randomUUID(), id: i.id })))
      useVtt.getState().select(sceneId, [])
      return
    }
    const step = scene.grid.type === 'none' ? 20 : scene.grid.size
    // Arrows, or WASD (without modifiers, so the tool letters still work otherwise).
    const letter = e.key.length === 1
    const key =
      letter && (e.ctrlKey || e.metaKey || e.altKey) ? '' : letter ? e.key.toLowerCase() : e.key
    const delta =
      key === 'ArrowLeft' || key === 'a'
        ? [-step, 0]
        : key === 'ArrowRight' || key === 'd'
          ? [step, 0]
          : key === 'ArrowUp' || key === 'w'
            ? [0, -step]
            : key === 'ArrowDown' || key === 's'
              ? [0, step]
              : null
    if (!delta) return
    const movable = picked.filter((i) => i.kind === 'token' && canDrag(viewer, i))
    // Letters move only tokens; with nothing to move they choose a tool.
    if (/^[wasd]$/.test(key) && !movable.length) return
    e.preventDefault()
    moveTo(
      picked
        .filter((i) => canDrag(viewer, i))
        .flatMap((i) =>
          'x' in i.data ? [{ id: i.id, x: i.data.x + delta[0]!, y: i.data.y + delta[1]! }] : [],
        ),
      e.ctrlKey,
    )
  }

  const menuItem = menu ? items.get(menu.id) : undefined
  const configured = configuring ? items.get(configuring) : undefined
  // A wall's menu sets every selected wall when it is one of them.
  const menuWalls =
    menuItem?.kind !== 'wall'
      ? []
      : selection.includes(menuItem.id)
        ? selection
            .map((id) => items.get(id))
            .filter((i): i is Extract<VttItem, { kind: 'wall' }> => i?.kind === 'wall')
        : [menuItem]
  const update = (item: VttItem, patch: Record<string, unknown>, hidden = item.hidden) =>
    commit([{ type: 'upsert', opId: crypto.randomUUID(), item: toInput(item, patch, hidden) }])
  const remove = (item: VttItem) =>
    commit([{ type: 'delete', opId: crypto.randomUUID(), id: item.id }])

  return (
    <>
      <div
        ref={host}
        tabIndex={0}
        aria-label={`Mapa: ${scene?.name ?? ''}`}
        className="absolute inset-0 outline-none"
        onPointerDown={() => host.current?.focus()}
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          if (viewer.gm && e.dataTransfer.types.includes(ASSET_DRAG_TYPE)) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
          }
        }}
        onDrop={onDrop}
      />
      {(!ready || !itemsLoaded) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="text-parchment/60 size-6 animate-spin" />
        </div>
      )}
      {textAt && tool.kind === 'draw' && (
        <TextInput
          at={{ x: textAt.cx, y: textAt.cy }}
          onDone={(text) => {
            setTextAt(null)
            if (!text.trim()) return
            commit([
              {
                type: 'upsert',
                opId: crypto.randomUUID(),
                item: {
                  id: crypto.randomUUID(),
                  kind: 'drawing',
                  hidden: false,
                  data: {
                    shape: 'text',
                    x: Math.round(textAt.x),
                    y: Math.round(textAt.y),
                    w: 0,
                    h: 0,
                    points: [],
                    text: text.trim().slice(0, 500),
                    fontSize: tool.style.fontSize,
                    stroke: tool.style.stroke,
                    strokeWidth: 0,
                    fill: null,
                    fillAlpha: 0.3,
                  },
                },
              },
            ])
          }}
        />
      )}
      {menu && menuItem?.kind === 'token' && !viewer.gm && (
        <PlayerTokenMenu
          item={menuItem}
          at={{ x: menu.x, y: menu.y }}
          onChange={(patch) => update(menuItem, patch)}
          onClose={() => setMenu(null)}
        />
      )}
      {menu && menuItem?.kind === 'token' && viewer.gm && (
        <TokenMenu
          key={menuItem.id}
          item={menuItem}
          viewingAs={viewAs === menuItem.id}
          onViewAs={(on) => onViewAs(on ? menuItem.id : null)}
          onConfigure={() => setConfiguring(menuItem.id)}
          at={{ x: menu.x, y: menu.y }}
          onChange={(patch, hidden) => update(menuItem, patch, hidden)}
          onDelete={() => remove(menuItem)}
          onClose={() => setMenu(null)}
        />
      )}
      <TokenConfig
        item={configured?.kind === 'token' ? configured : null}
        table={table}
        units={scene?.grid.units ?? ''}
        onChange={(item, patch) => update(item, patch)}
        onClose={() => setConfiguring(null)}
      />
      {menu && menuItem?.kind === 'wall' && (
        <WallMenu
          key={menuItem.id}
          wall={menuItem.data}
          count={menuWalls.length}
          units={scene?.grid.units ?? ''}
          at={{ x: menu.x, y: menu.y }}
          onChange={(patch) =>
            commit(
              menuWalls.map((w) => ({
                type: 'upsert',
                opId: crypto.randomUUID(),
                item: toInput(w, patch),
              })),
            )
          }
          onDelete={() =>
            commit(menuWalls.map((w) => ({ type: 'delete', opId: crypto.randomUUID(), id: w.id })))
          }
          onClose={() => setMenu(null)}
        />
      )}
      {menu && menuItem?.kind === 'light' && (
        <LightMenu
          key={menuItem.id}
          light={menuItem.data}
          units={scene?.grid.units ?? ''}
          at={{ x: menu.x, y: menu.y }}
          onChange={(data) => update(menuItem, data)}
          onDelete={() => remove(menuItem)}
          onClose={() => setMenu(null)}
        />
      )}
      {menu && menuItem && (menuItem.kind === 'drawing' || menuItem.kind === 'template') && (
        <ItemMenu
          item={menuItem}
          gm={viewer.gm}
          at={{ x: menu.x, y: menu.y }}
          onChange={(patch, hidden) => update(menuItem, patch, hidden)}
          onDelete={() => remove(menuItem)}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}

/** Where the text tool asks for its words. */
function TextInput({
  at,
  onDone,
}: {
  at: { x: number; y: number }
  onDone: (text: string) => void
}) {
  const [value, setValue] = useState('')
  const done = useRef(false)
  const finish = (text: string) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <input
      autoFocus
      value={value}
      maxLength={500}
      placeholder="Texto no mapa (Enter)"
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(value)
        if (e.key === 'Escape') finish('')
      }}
      onBlur={() => finish(value)}
      className="border-accent bg-surface/95 text-fg fixed z-50 h-8 w-64 rounded-md border px-2 text-sm shadow-xl outline-none"
      style={{ left: at.x, top: at.y }}
    />
  )
}

const EMPTY: string[] = []
const NO_GHOSTS: Record<string, Ghost> = {}
const NO_RULERS: Record<string, { points: { x: number; y: number }[]; color: string; at: number }> =
  {}
const NO_PINGS: { x: number; y: number; color: string; pull: boolean; at: number }[] = []

type ItemInput = Extract<VttOp, { type: 'upsert' }>['item']

/** An item as an upsert's payload, with some data changed. */
function toInput(
  item: VttItem,
  patch: Record<string, unknown> = {},
  hidden = item.hidden,
): ItemInput {
  return { id: item.id, kind: item.kind, hidden, data: { ...item.data, ...patch } } as ItemInput
}

/** An upsert of a token with some of its data changed. */
export function upsertToken(
  item: Extract<VttItem, { kind: 'token' }>,
  patch: Partial<TokenData>,
  hidden = item.hidden,
): VttOp {
  return { type: 'upsert', opId: crypto.randomUUID(), item: toInput(item, patch, hidden) }
}
