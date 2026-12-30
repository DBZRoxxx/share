import type { VttAsset } from '@share/shared/vtt'
import { create } from 'zustand'
import { vttApi } from '@/lib/vtt-api'

/** The maps and tokens of each Portal (the VTT library). */
interface VttAssetsState {
  byPortal: Record<string, VttAsset[]>
  load: (portalId: string) => Promise<void>
  add: (asset: VttAsset) => void
  remove: (portalId: string, assetId: string) => void
}

/** One request at a time per Portal. */
const loading = new Map<string, Promise<void>>()

export const useVttAssets = create<VttAssetsState>()((set) => ({
  byPortal: {},
  load: (portalId) => {
    const pending = loading.get(portalId)
    if (pending) return pending
    const request = vttApi
      .assets(portalId)
      .then(({ assets }) => set((s) => ({ byPortal: { ...s.byPortal, [portalId]: assets } })))
      .catch((error: unknown) => console.warn('[vtt] assets not loaded', error))
      .finally(() => loading.delete(portalId))
    loading.set(portalId, request)
    return request
  },
  add: (asset) =>
    set((s) => ({
      byPortal: {
        ...s.byPortal,
        [asset.portalId]: [asset, ...(s.byPortal[asset.portalId] ?? [])],
      },
    })),
  remove: (portalId, assetId) =>
    set((s) => ({
      byPortal: {
        ...s.byPortal,
        [portalId]: (s.byPortal[portalId] ?? []).filter((a) => a.id !== assetId),
      },
    })),
}))
