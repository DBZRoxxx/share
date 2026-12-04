import type { TrackReferenceOrPlaceholder } from '@livekit/components-react'
import { WATCH_KEY, tileKey } from './room-ui'

/** What the stage shows: people's cameras and screens, and the watch party. */
export type StageTile = { kind: 'track'; ref: TrackReferenceOrPlaceholder } | { kind: 'watch' }

export const WATCH_TILE: StageTile = { kind: 'watch' }

export function keyOf(tile: StageTile): string {
  return tile.kind === 'watch' ? WATCH_KEY : tileKey(tile.ref.participant, tile.ref.source)
}

export const asTiles = (refs: TrackReferenceOrPlaceholder[]): StageTile[] =>
  refs.map((ref) => ({ kind: 'track', ref }))
