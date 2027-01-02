import { describe, expect, it } from 'vitest'
import {
  applyOp,
  canDrag,
  compact,
  gridSchema,
  mergeServer,
  opProblem,
  settle,
  snapToken,
  tokenDataSchema,
  view,
  vttOpsRequestSchema,
  type Pending,
  type TokenData,
  type VttItem,
  type VttOp,
} from './index'

type TokenItem = Extract<VttItem, { kind: 'token' }>

const GM = { userId: 'a0000000-0000-4000-8000-000000000001', gm: true }
const ANA = { userId: 'a0000000-0000-4000-8000-000000000002', gm: false }
const BIA = { userId: 'a0000000-0000-4000-8000-000000000003', gm: false }
const T1 = 'b0000000-0000-4000-8000-000000000001'
const T2 = 'b0000000-0000-4000-8000-000000000002'

const token = (over: Partial<TokenData> = {}, item: Partial<TokenItem> = {}): TokenItem => ({
  id: T1,
  kind: 'token',
  data: tokenDataSchema.parse({ assetId: null, x: 100, y: 100, owners: [ANA.userId], ...over }),
  hidden: false,
  ownerId: GM.userId,
  seq: 1,
  ...item,
})

const move = (item: TokenItem, x: number, y: number, opId = 'op1'): VttOp => ({
  type: 'upsert',
  opId,
  item: { id: item.id, kind: 'token', hidden: item.hidden, data: { ...item.data, x, y } },
})

describe('opProblem', () => {
  it('lets the Mestre do anything', () => {
    expect(opProblem(GM, null, move(token(), 0, 0))).toBeNull()
    expect(opProblem(GM, token(), { type: 'delete', opId: 'd', id: T1 })).toBeNull()
  })

  it('lets an owner move and turn their token, and nothing else', () => {
    const t = token()
    expect(opProblem(ANA, t, move(t, 200, 300))).toBeNull()
    const renamed: VttOp = {
      type: 'upsert',
      opId: 'r',
      item: { id: T1, kind: 'token', hidden: false, data: { ...t.data, name: 'Outro' } },
    }
    expect(opProblem(ANA, t, renamed)).toMatch(/só pode mover/)
  })

  it("lets an owner pick their rim's color, but not take the rim off", () => {
    const t = token()
    const set = (data: Partial<TokenData>): VttOp => ({
      type: 'upsert',
      opId: 'c',
      item: { id: T1, kind: 'token', hidden: false, data: { ...t.data, ...data } },
    })
    expect(opProblem(ANA, t, set({ frameColor: '#b3261e' }))).toBeNull()
    expect(opProblem(ANA, t, set({ frame: false }))).toMatch(/só pode mover/)
    expect(opProblem(BIA, t, set({ frameColor: '#b3261e' }))).toMatch(/não é seu/)
    expect(opProblem(GM, t, set({ frame: false }))).toBeNull()
    expect(tokenDataSchema.safeParse({ ...t.data, frameColor: 'red' }).success).toBe(false)
  })

  it('gives tokens from before the rim one, in the usual color', () => {
    const { frame: _frame, frameColor: _color, ...old } = token().data
    expect(tokenDataSchema.parse(old)).toMatchObject({ frame: true, frameColor: null })
  })

  it('refuses tokens of others, locked or hidden ones, creating and deleting tokens', () => {
    const t = token()
    expect(opProblem(BIA, t, move(t, 0, 0))).toMatch(/não é seu/)
    expect(opProblem(ANA, token({ locked: true }), move(t, 0, 0))).toMatch(/travado/)
    expect(opProblem(ANA, token({}, { hidden: true }), move(t, 0, 0))).toMatch(/oculto/)
    expect(opProblem(ANA, null, move(t, 0, 0))).toMatch(/põe tokens/)
    expect(opProblem(ANA, t, { type: 'delete', opId: 'd', id: T1 })).toMatch(/apaga isso/)
  })

  it('knows who drags what', () => {
    expect(canDrag(ANA, token())).toBe(true)
    expect(canDrag(BIA, token())).toBe(false)
    expect(canDrag(GM, token({ locked: true }))).toBe(false)
  })
})

describe('snapToken', () => {
  const grid = gridSchema.parse({ size: 100, offsetX: 10, offsetY: 0 })
  it('puts tokens on cell corners, small ones on half cells', () => {
    expect(snapToken(149, 251, 1, 1, grid)).toEqual({ x: 110, y: 300 })
    expect(snapToken(149, 226, 0.5, 0.5, grid)).toEqual({ x: 160, y: 250 })
  })
  it('leaves them where dropped without a grid', () => {
    expect(snapToken(149, 251, 1, 1, { ...grid, type: 'none' })).toEqual({ x: 149, y: 251 })
  })
})

describe('local first', () => {
  const server = new Map([[T1, token()]])
  const p = (op: VttOp, userId = ANA.userId): Pending => ({ op, userId })

  it('shows a pending move at once, over the server state', () => {
    const shown = view(server, [p(move(token(), 500, 500))])
    expect((shown.get(T1) as TokenItem).data).toMatchObject({ x: 500, y: 500 })
    expect((server.get(T1) as TokenItem).data).toMatchObject({ x: 100, y: 100 })
  })

  it('keeps the pending move on top when an older server state arrives', () => {
    const pending = [p(move(token(), 500, 500))]
    const fresh = mergeServer(server, [token({ x: 120 }, { seq: 2 })])
    expect((view(fresh, pending).get(T1) as TokenItem).data.x).toBe(500)
  })

  it('takes the server answer and drops the answered operation', () => {
    const pending = [p(move(token(), 500, 500, 'op1'))]
    const answered = mergeServer(server, [token({ x: 500, y: 500 }, { seq: 3 })])
    const left = settle(pending, new Set(['op1']))
    expect(left).toEqual([])
    expect((view(answered, left).get(T1) as TokenItem).data.x).toBe(500)
  })

  it('undoes only a refused operation', () => {
    const t2 = token({ x: 0 }, { id: T2 })
    const base = new Map([...server, [T2, t2]])
    const pending = [p(move(token(), 500, 500, 'mine')), p(move(t2, 900, 900, 'refused'))]
    const left = settle(pending, new Set(['refused']))
    const shown = view(base, left)
    expect((shown.get(T1) as TokenItem).data.x).toBe(500)
    expect((shown.get(T2) as TokenItem).data.x).toBe(0)
  })

  it('ignores server updates older than what it knows', () => {
    const merged = mergeServer(new Map([[T1, token({ x: 7 }, { seq: 9 })]]), [
      token({ x: 1 }, { seq: 4 }),
    ])
    expect((merged.get(T1) as TokenItem).data.x).toBe(7)
  })

  it('removes items the server says are gone (or hidden from this player)', () => {
    expect(mergeServer(server, [{ id: T1, deleted: true, seq: 5 }]).has(T1)).toBe(false)
  })

  it('creates with the maker as owner and deletes', () => {
    const created = applyOp(new Map(), p(move(token(), 1, 1), GM.userId))
    expect(created.get(T1)!.ownerId).toBe(GM.userId)
    expect(applyOp(created, p({ type: 'delete', opId: 'x', id: T1 })).size).toBe(0)
  })

  it('sends only the last operation of each item', () => {
    const queue = [
      p(move(token(), 1, 1, 'a')),
      p(move(token({}, { id: T2 }), 2, 2, 'b')),
      p(move(token(), 3, 3, 'c')),
    ]
    expect(compact(queue).map((q) => q.op.opId)).toEqual(['b', 'c'])
  })

  it('validates a batch of operations', () => {
    expect(vttOpsRequestSchema.safeParse({ ops: [move(token(), 1, 1)] }).success).toBe(true)
    expect(vttOpsRequestSchema.safeParse({ ops: [] }).success).toBe(false)
  })
})
