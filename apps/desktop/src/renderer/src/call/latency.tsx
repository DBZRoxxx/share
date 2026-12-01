import type { Room } from 'livekit-client'
import { useEffect, useState } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

/** How often the latency shown is refreshed. */
const POLL_MS = 2000

export type LatencyQuality = 'good' | 'fair' | 'poor'

/** Up to 100 ms is good, up to 250 ms fair, more is poor. */
export function latencyQuality(ms: number): LatencyQuality {
  if (ms <= 100) return 'good'
  if (ms <= 250) return 'fair'
  return 'poor'
}

const QUALITY: Record<LatencyQuality, { label: string; color: string; bars: number }> = {
  good: { label: 'Boa', color: 'text-success', bars: 4 },
  fair: { label: 'Média', color: 'text-warning', bars: 3 },
  poor: { label: 'Ruim', color: 'text-danger', bars: 1 },
}

/**
 * Round trip to the Portal's server (LiveKit's signal connection), in ms, or
 * null until the first measurement.
 */
function useServerLatency(room: Room): number | null {
  const [ms, setMs] = useState<number | null>(null)
  useEffect(() => {
    const read = () => {
      const rtt = room.engine?.client?.rtt
      setMs(typeof rtt === 'number' && rtt > 0 ? Math.round(rtt) : null)
    }
    read()
    const timer = setInterval(read, POLL_MS)
    return () => clearInterval(timer)
  }, [room])
  return ms
}

/** Signal bars, left of "Na voz": color and bar count follow the latency; hover shows the ms. */
export function LatencyIndicator({ room }: { room: Room }) {
  const ms = useServerLatency(room)
  const quality = ms === null ? null : QUALITY[latencyQuality(ms)]
  const label =
    ms === null || !quality ? 'Medindo a latência…' : `Latência: ${ms} ms · ${quality.label}`
  return (
    <Tooltip content={label} side="top">
      <span
        role="img"
        aria-label={label}
        tabIndex={0}
        className={cn(
          'hover:bg-surface-3 flex size-7 shrink-0 items-center justify-center rounded-lg',
          quality ? quality.color : 'text-muted',
        )}
      >
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
          {[
            { x: 1, y: 11, h: 4 },
            { x: 5, y: 8, h: 7 },
            { x: 9, y: 5, h: 10 },
            { x: 13, y: 1, h: 14 },
          ].map((b, i) => (
            <rect
              key={b.x}
              x={b.x}
              y={b.y}
              width={2.5}
              height={b.h}
              rx={1}
              fill="currentColor"
              opacity={quality && i < quality.bars ? 1 : 0.25}
            />
          ))}
        </svg>
      </span>
    </Tooltip>
  )
}
