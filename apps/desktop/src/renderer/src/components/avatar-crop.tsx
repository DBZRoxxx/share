import { RotateCw } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Slider } from '@/components/ui/primitives'

const VIEW = 280
const OUTPUT = 256

/**
 * Round crop for a profile photo: drag to frame, slider to zoom, rotate in
 * 90° steps. Gives back a 256 px WebP, small enough for any upload limit.
 */
export function AvatarCropDialog({
  file,
  onCancel,
  onDone,
}: {
  file: File | null
  onCancel: () => void
  onDone: (image: Blob) => void
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      setImg(image)
      setZoom(1)
      setRotation(0)
      setOffset({ x: 0, y: 0 })
    }
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Scale so the shorter side fills the circle at zoom 1.
  const rotated = rotation % 180 !== 0
  const w = img ? (rotated ? img.naturalHeight : img.naturalWidth) : 1
  const h = img ? (rotated ? img.naturalWidth : img.naturalHeight) : 1
  const base = VIEW / Math.min(w, h)
  const scale = base * zoom

  const onPointerDown = (e: PointerEvent) => {
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drag.current) return
    setOffset({
      x: drag.current.ox + e.clientX - drag.current.x,
      y: drag.current.oy + e.clientY - drag.current.y,
    })
  }

  const save = async () => {
    if (!img) return
    setBusy(true)
    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT
    canvas.height = OUTPUT
    const ctx = canvas.getContext('2d')
    if (!ctx) return setBusy(false)
    const k = OUTPUT / VIEW
    ctx.translate(OUTPUT / 2 + offset.x * k, OUTPUT / 2 + offset.y * k)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.scale(scale * k, scale * k)
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)
    canvas.toBlob(
      (blob) => {
        setBusy(false)
        if (blob) onDone(blob)
      },
      'image/webp',
      0.9,
    )
  }

  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent title="Ajustar foto" description="Arraste para posicionar e use o zoom.">
        <div className="flex flex-col items-center gap-5 px-6 pb-6">
          <div
            className="bg-surface-2 relative cursor-grab touch-none overflow-hidden rounded-2xl active:cursor-grabbing"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = null)}
          >
            {img && (
              <img
                src={img.src}
                alt=""
                draggable={false}
                className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
                style={{
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${scale})`,
                }}
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(0_0_0/0.6)] ring-2 ring-white/80"
            />
          </div>
          <div className="flex w-full items-center gap-3">
            <span className="text-muted text-sm">Zoom</span>
            <Slider
              thumbLabel="Zoom"
              min={1}
              max={4}
              step={0.01}
              value={[zoom]}
              onValueChange={([v]) => setZoom(v ?? 1)}
            />
            <Button
              size="icon"
              variant="outline"
              aria-label="Girar 90 graus"
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw />
            </Button>
          </div>
          <div className="flex w-full justify-end gap-2">
            <Button variant="ghost" onClick={onCancel}>
              Cancelar
            </Button>
            <Button variant="primary" disabled={!img || busy} onClick={() => void save()}>
              Usar esta foto
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
