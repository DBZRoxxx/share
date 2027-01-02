import { ITEM_QUANTITY_MAX, type TableItem } from '@share/shared/items'
import { Loader2, Search } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'
import { matchesName } from '@/sheets/sheet-list'
import { useItems } from '@/stores/items'
import { ItemPicture } from './item-picture'

/** The Mestre's items at a mesa, to search and pick from. */
export function ItemList({
  channelId,
  action,
  children,
}: {
  channelId: string
  /** Beside the search (the button for a new item). */
  action: ReactNode
  /** One line of the list. */
  children: (item: TableItem, body: ReactNode) => ReactNode
}) {
  const items = useItems((s) => s.byTable[channelId])
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const load = () => {
    setFailed(false)
    useItems
      .getState()
      .load(channelId)
      .catch(() => setFailed(true))
  }
  useEffect(() => {
    useItems
      .getState()
      .load(channelId)
      .catch(() => setFailed(true))
  }, [channelId])
  const shown = items?.filter((i) => matchesName(i.name, search))
  return (
    <>
      <div className="flex items-center gap-2 px-6 pb-3">
        <label className="relative block min-w-0 flex-1">
          <Search className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            type="search"
            aria-label="Procurar item"
            placeholder="Procurar item"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {action}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {!shown ? (
          failed ? (
            <div className="text-muted flex flex-col items-center gap-2 py-10 text-sm">
              Não deu para carregar os itens.
              <Button size="sm" onClick={load}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <Loader2 className="text-accent mx-auto my-10 size-5 animate-spin" />
          )
        ) : shown.length ? (
          <ul className="flex flex-col gap-1">
            {shown.map((item) => (
              <li key={item.id}>
                {children(
                  item,
                  <>
                    <ItemPicture url={item.imageUrl} name={item.name} className="size-10 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      {item.note && (
                        <span className="text-muted block truncate text-xs">{item.note}</span>
                      )}
                    </span>
                  </>,
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted py-10 text-center text-sm">
            {search.trim()
              ? `Nenhum item com “${search.trim()}”.`
              : 'Nenhum item ainda. Crie o primeiro para poder dar aos jogadores.'}
          </p>
        )}
      </div>
    </>
  )
}

/** How many of an item to give. */
export function QuantityInput({
  value,
  onChange,
}: {
  value: number
  onChange: (quantity: number) => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      Quantidade
      <Input
        type="number"
        min={1}
        max={ITEM_QUANTITY_MAX}
        className="h-9 w-20"
        value={value || ''}
        onChange={(e) =>
          onChange(
            Math.min(ITEM_QUANTITY_MAX, Math.max(0, Math.floor(Number(e.target.value) || 0))),
          )
        }
      />
    </label>
  )
}
