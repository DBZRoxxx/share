import type { TableDetail } from '@share/shared/table'
import { VISION_MODES, type TokenData, type VttItem } from '@share/shared/vtt'
import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { FrameColor } from './frame-color'
import { LightFields, NumberField, Slider } from './map-menus'
import { BarFields, OwnerSelect } from './token-menu'

const VISION_LABEL: Record<TokenData['vision']['mode'], string> = {
  basic: 'Visão básica',
  darkvision: 'Visão no escuro (em cinza)',
}

const tab = 'flex flex-col gap-3 px-6 pb-6 text-xs data-[state=inactive]:hidden'

/**
 * A token's settings, like Foundry's token config: identity (name, size,
 * who moves it, life, turning toward the cursor), vision (range, angle,
 * mode) and the light it carries. Changes apply at once.
 */
export function TokenConfig({
  item,
  table,
  units,
  onChange,
  onClose,
}: {
  item: Extract<VttItem, { kind: 'token' }> | null
  table: TableDetail
  units: string
  onChange: (item: Extract<VttItem, { kind: 'token' }>, patch: Partial<TokenData>) => void
  onClose: () => void
}) {
  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      {item && (
        <DialogContent
          title={`Token: ${item.data.name || 'sem nome'}`}
          className="w-[min(480px,calc(100vw-2rem))]"
        >
          <Settings
            key={item.id}
            data={item.data}
            table={table}
            units={units}
            onChange={(patch) => onChange(item, patch)}
          />
        </DialogContent>
      )}
    </Dialog>
  )
}

function Settings({
  data,
  table,
  units,
  onChange,
}: {
  data: TokenData
  table: TableDetail
  units: string
  onChange: (patch: Partial<TokenData>) => void
}) {
  const [name, setName] = useState(data.name)
  const vision = data.vision
  const setVision = (patch: Partial<TokenData['vision']>) =>
    onChange({ vision: { ...vision, ...patch } })
  return (
    <Tabs defaultValue="identity" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <TabsList className="mx-6 mb-3 self-start">
        <TabsTrigger value="identity">Identidade</TabsTrigger>
        <TabsTrigger value="vision">Visão</TabsTrigger>
        <TabsTrigger value="light">Luz</TabsTrigger>
      </TabsList>

      <TabsContent forceMount value="identity" className={tab}>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Nome</span>
          <input
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name !== data.name && onChange({ name })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="border-border bg-surface focus:border-accent h-8 rounded-md border px-2 text-sm outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Largura (casas)"
            value={data.w}
            onCommit={(w) => onChange({ w: Math.max(0.25, Math.min(20, w)) })}
          />
          <NumberField
            label="Altura (casas)"
            value={data.h}
            onCommit={(h) => onChange({ h: Math.max(0.25, Math.min(20, h)) })}
          />
        </div>
        <Slider
          label="Rotação"
          value={((data.rotation % 360) + 360) % 360}
          min={0}
          max={355}
          step={5}
          shown={`${Math.round(((data.rotation % 360) + 360) % 360)}°`}
          onChange={(rotation) => onChange({ rotation })}
        />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={data.faceCursor}
            onChange={(e) => onChange({ faceCursor: e.target.checked })}
            className="accent-accent mt-0.5"
          />
          <span>
            Virar para o cursor
            <span className="text-muted block">
              Selecionado, o token gira para onde está o mouse de quem o move.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={data.frame !== false}
            onChange={(e) => onChange({ frame: e.target.checked })}
            className="accent-accent mt-0.5"
          />
          <span>
            Token redondo com borda
            <span className="text-muted block">
              Desligado, a imagem aparece inteira, como foi enviada.
            </span>
          </span>
        </label>
        {data.frame !== false && <FrameColor data={data} onChange={onChange} />}
        <OwnerSelect data={data} table={table} onChange={onChange} />
        {!data.characterId && <BarFields bar={data.bar} onChange={(bar) => onChange({ bar })} />}
      </TabsContent>

      <TabsContent forceMount value="vision" className={tab}>
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={vision.enabled}
            onChange={(e) => setVision({ enabled: e.target.checked })}
            className="accent-accent mt-0.5"
          />
          <span>
            Visão ligada
            <span className="text-muted block">
              O token vê os lugares iluminados na sua linha de visão (quando a cena usa a visão dos
              tokens).
            </span>
          </span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label={`Alcance da visão (${units})`}
            value={vision.range}
            onCommit={(range) => setVision({ range })}
          />
          <NumberField
            label="Ângulo de visão (graus)"
            value={vision.angle}
            onCommit={(angle) => setVision({ angle: Math.max(1, Math.min(360, angle)) })}
          />
        </div>
        <p className="text-muted -mt-1">
          O alcance é o quanto ele enxerga sem nenhuma luz. O ângulo abre a partir de onde o token
          olha (360: em volta).
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Modo de visão</span>
          <select
            value={vision.mode}
            onChange={(e) => setVision({ mode: e.target.value as TokenData['vision']['mode'] })}
            className="border-border bg-surface h-8 rounded-md border px-1.5 text-sm outline-none"
          >
            {VISION_MODES.map((m) => (
              <option key={m} value={m}>
                {VISION_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      </TabsContent>

      <TabsContent forceMount value="light" className={tab}>
        <LightFields
          light={data.light}
          units={units}
          token
          onChange={(patch) => onChange({ light: { ...data.light, ...patch } })}
        />
      </TabsContent>
    </Tabs>
  )
}
