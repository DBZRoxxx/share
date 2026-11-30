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

export const useVttAssets = create<VttAssetsState>()((set) => ({
  byPortal: {},
  load: async (portalId) => {
    try {
      const { assets } = await vttApi.assets(portalId)
      set((s) => ({ byPortal: { ...s.byPortal, [portalId]: assets } }))
    } catch (error) {
      console.warn('[vtt] assets not loaded', error)
    }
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
