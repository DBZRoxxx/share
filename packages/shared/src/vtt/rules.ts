import type { TokenData, VttGrid, VttItem, VttOp } from './schema'
import { moveBlocked, type MoveWall } from './vision'

/**
 * Who may do what on a scene, and where things land on the grid. Pure: the
 * server enforces it, the app uses it to grey out what would be refused.
 */

export interface VttViewer {
  userId: string
  /** The Mestre or an admin of the mesa. */
  gm: boolean
}

/** What a move is checked against: the scene's walls and its cell size. */
export interface MoveContext {
  walls: readonly MoveWall[]
  cell: number
}

/** A refusal the app keeps quiet about: the token going back already says it. */
export const WALL_IN_THE_WAY = 'Há uma parede no caminho.'

/** Only the Mestre makes these. */
const GM_KINDS = new Set(['token', 'wall', 'light'])

/**
 * Why a player's operation is refused (null: allowed). The Mestre may do
 * anything. With `move`, a player's token may not go through a wall.
 */
export function opProblem(
  viewer: VttViewer,
  current: VttItem | null,
  op: VttOp,
  move?: MoveContext,
): string | null {
  if (viewer.gm) return null
  if (op.type === 'delete') {
    if (!current) return null
    return GM_KINDS.has(current.kind) ? 'Só o Mestre apaga isso.' : ownProblem(viewer, current)
  }
  const next = op.item
  if (next.hidden) return 'Só o Mestre esconde coisas no mapa.'
  if (!current) {
    return next.kind === 'token'
      ? 'Só o Mestre põe tokens no mapa.'
      : GM_KINDS.has(next.kind)
        ? 'Só o Mestre muda paredes e luzes.'
        : null
  }
  if (current.kind !== next.kind) return 'Item inválido.'
  if (current.hidden || next.hidden) return 'Só o Mestre mexe no que está oculto.'
  if (current.kind === 'token' && next.kind === 'token') {
    if (!current.data.owners.includes(viewer.userId)) return 'Este token não é seu.'
    if (current.data.locked) return 'Este token está travado.'
    // Owners move and turn their token, and choose its rim's color and whether
    // it turns toward their cursor; the rest is the Mestre's.
    if (mestrePart(current.data) !== mestrePart(next.data)) {
      return 'Você só pode mover, girar e mudar a cor da borda do seu token.'
    }
    if (move) {
      const half = (current.data.w * move.cell) / 2
      const from = { x: current.data.x + half, y: current.data.y + half }
      const to = { x: next.data.x + half, y: next.data.y + half }
      if (moveBlocked(from, to, move.walls)) return WALL_IN_THE_WAY
    }
    return null
  }
  if (current.kind === 'wall' && next.kind === 'wall') {
    // Players open and close doors (not secret or locked ones), nothing else.
    const { state: was, ...wall } = current.data
    const { state: now, ...same } = next.data
    if (current.data.door !== 'door') return 'Só o Mestre muda paredes.'
    if (was === 'locked') return 'A porta está trancada.'
    if (now === 'locked' || JSON.stringify(sorted(wall)) !== JSON.stringify(sorted(same))) {
      return 'Você só pode abrir e fechar a porta.'
    }
    return null
  }
  if (GM_KINDS.has(current.kind)) return 'Só o Mestre muda isso.'
  return ownProblem(viewer, current)
}

/** What only the Mestre changes of a token, to compare. */
function mestrePart(data: TokenData): string {
  const { x: _x, y: _y, rotation: _r, faceCursor: _f, frameColor: _c, ...rest } = data
  return JSON.stringify(sorted(rest))
}

const ownProblem = (viewer: VttViewer, item: VttItem) =>
  item.ownerId === viewer.userId ? null : 'Isso não é seu.'

function sorted<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ) as T
}

/** Whether this viewer moves this item by dragging it. */
export function canDrag(viewer: VttViewer, item: VttItem): boolean {
  if (item.kind === 'token') {
    if (viewer.gm) return !item.data.locked
    return !item.hidden && !item.data.locked && item.data.owners.includes(viewer.userId)
  }
  return canEdit(viewer, item)
}

/** Whether this viewer changes or deletes this item (drawings and areas are their maker's). */
export function canEdit(viewer: VttViewer, item: VttItem): boolean {
  if (viewer.gm) return true
  if (item.hidden) return false
  return GM_KINDS.has(item.kind) ? false : item.ownerId === viewer.userId
}

/** Whether this viewer opens and closes this door. */
export function canUseDoor(viewer: VttViewer, item: VttItem): boolean {
  if (item.kind !== 'wall' || item.data.door === 'none') return false
  if (viewer.gm) return true
  return item.data.door === 'door' && item.data.state !== 'locked' && !item.hidden
}

/** Where a token of `w` × `h` cells dropped with its top-left at (x, y) lands. */
export function snapToken(
  x: number,
  y: number,
  w: number,
  h: number,
  grid: VttGrid,
): { x: number; y: number } {
  if (grid.type === 'none') return { x, y }
  const s = grid.size
  // Tokens smaller than a cell snap to half cells; others to cell corners.
  const step = w < 1 || h < 1 ? s / 2 : s
  const snap = (v: number, offset: number) => Math.round((v - offset) / step) * step + offset
  return { x: snap(x, grid.offsetX), y: snap(y, grid.offsetY) }
}

/** The cell (column, row) that holds a map point. */
export function cellAt(x: number, y: number, grid: VttGrid): { col: number; row: number } {
  return {
    col: Math.floor((x - grid.offsetX) / grid.size),
    row: Math.floor((y - grid.offsetY) / grid.size),
  }
}
