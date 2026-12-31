import { WALL_IN_THE_WAY, type VttItem } from '@share/shared/vtt'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ items: vi.fn(), ops: vi.fn(), scenes: vi.fn() }))
vi.mock('@/lib/vtt-api', () => ({ vttApi: api }))
vi.mock('@/lib/latest', () => import('../lib/latest'))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

import { useVtt } from './vtt'

const item = (id: string, seq: number) =>
  ({ id, seq, kind: 'token', data: {} }) as unknown as VttItem
const ids = (scene: string) => [...(useVtt.getState().scenes[scene]?.server.keys() ?? [])]
const viewing = (scene: string) =>
  useVtt.setState({ tables: { mesa: { scenes: [], viewing: scene } } })

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  for (const f of Object.values(api)) f.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('scene items', () => {
  it('fetches what changed while the scene was loading', async () => {
    let answer!: (r: object) => void
    api.items.mockReturnValueOnce(new Promise((r) => (answer = r)))
    api.items.mockResolvedValueOnce({ items: [item('b', 7)], seq: 7 })
    const loading = useVtt.getState().loadItems('mesa', 's1')
    useVtt.getState().onItemsEvent('mesa', 's1', 7)
    answer({ items: [item('a', 5)], seq: 5 })
    await loading
    expect(ids('s1')).toEqual(['a', 'b'])
    expect(useVtt.getState().scenes.s1?.seq).toBe(7)
  })

  it('tries again when the scene did not load', async () => {
    viewing('s2')
    api.items.mockRejectedValueOnce(new Error('offline'))
    api.items.mockResolvedValueOnce({ items: [item('a', 1)], seq: 1 })
    await useVtt.getState().loadItems('mesa', 's2')
    expect(ids('s2')).toEqual([])
    await vi.advanceTimersByTimeAsync(2000)
    expect(ids('s2')).toEqual(['a'])
  })

  it('does not insist on a scene that is gone', async () => {
    viewing('s3')
    api.items.mockRejectedValueOnce(Object.assign(new Error('gone'), { status: 404 }))
    await useVtt.getState().loadItems('mesa', 's3')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.items).toHaveBeenCalledOnce()
  })

  it("fetches someone else's change written just before the user's own", async () => {
    api.items.mockResolvedValueOnce({ items: [], seq: 1 })
    await useVtt.getState().loadItems('mesa', 's4')
    api.ops.mockResolvedValueOnce({ items: [item('mine', 3)], seq: 3, rejected: [] })
    api.items.mockResolvedValueOnce({ items: [item('theirs', 2), item('mine', 3)], seq: 3 })
    useVtt.getState().commit('mesa', 's4', 'me', [{ opId: 'o', type: 'delete', id: 'x' } as never])
    await vi.advanceTimersByTimeAsync(100)
    expect(ids('s4').sort()).toEqual(['mine', 'theirs'])
  })

  it('says why a change was refused, but not that a wall was in the way', async () => {
    const refuse = async (scene: string, ...errors: string[]) => {
      api.items.mockResolvedValue({ items: [], seq: 1 })
      await useVtt.getState().loadItems('mesa', scene)
      const rejected = errors.map((error) => ({ opId: 'o', error }))
      api.ops.mockResolvedValueOnce({ items: [], seq: 1, rejected })
      const op = { opId: 'o', type: 'delete', id: 'x' } as never
      useVtt.getState().commit('mesa', scene, 'me', [op])
      await vi.advanceTimersByTimeAsync(100)
      expect(api.ops).toHaveBeenCalled()
    }
    await refuse('s6', WALL_IN_THE_WAY)
    expect(toast.error).not.toHaveBeenCalled()
    await refuse('s7', WALL_IN_THE_WAY, 'Este token está travado.')
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Este token está travado.')
  })

  it('asks for the changes, never the whole scene, when it has few of them', async () => {
    api.items.mockResolvedValueOnce({ items: [item('a', 2)], seq: 3 })
    await useVtt.getState().loadItems('mesa', 's5')
    // Hidden from the Jogador: only an "after" request says so.
    api.items.mockResolvedValueOnce({ items: [{ id: 'a', deleted: true, seq: 4 }], seq: 4 })
    useVtt.getState().onItemsEvent('mesa', 's5', 4)
    await vi.advanceTimersByTimeAsync(0)
    expect(api.items).toHaveBeenLastCalledWith('mesa', 's5', 1)
    expect(ids('s5')).toEqual([])
  })
})
