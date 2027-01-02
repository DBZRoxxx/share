import type { TableItem } from '@share/shared/items'
import type { TableDetail } from '@share/shared/table'
import { Gift, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { confirmAction } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { itemApi } from '@/lib/item-api'
import { useItems } from '@/stores/items'
import { useTableUi } from '@/stores/table-ui'
import { GiveToDialog } from './give-item'
import { MestreItemForm } from './item-form'
import { ItemList } from './item-list'

/** The Mestre's items at a mesa: making them and giving them to characters. */
export function ItemsWindow({ table }: { table: TableDetail }) {
  const channelId = table.channelId
  const open = useTableUi((s) => s.items === channelId) && table.me?.tag === 'mestre'
  const [editing, setEditing] = useState<TableItem | 'new' | null>(null)
  const [giving, setGiving] = useState<TableItem | null>(null)
  if (!open) return null
  const remove = async (item: TableItem) => {
    const sure = await confirmAction({
      title: `Apagar “${item.name}”?`,
      description: 'Ele sai da sua lista. Quem já recebeu este item continua com ele.',
      action: 'Apagar',
    })
    if (!sure) return
    try {
      await itemApi.remove(channelId, item.id)
      useItems.getState().drop(channelId, item.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para apagar o item.')
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && useTableUi.getState().setItems(null)}>
      <DialogContent
        title="Itens"
        description="Só você vê esta lista. Crie os itens e dê aos personagens da mesa."
        className="h-[min(720px,calc(100vh-4rem))] w-[min(640px,calc(100vw-2rem))]"
      >
        <ItemList
          channelId={channelId}
          action={
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus /> Novo item
            </Button>
          }
        >
          {(item, body) => (
            <div className="hover:bg-surface-2 flex items-center gap-1 rounded-xl px-2 py-2">
              <button
                type="button"
                aria-label={`Editar ${item.name}`}
                onClick={() => setEditing(item)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                {body}
              </button>
              <Button size="sm" variant="outline" onClick={() => setGiving(item)}>
                <Gift /> Dar a…
              </Button>
              <IconAction label={`Editar ${item.name}`} onClick={() => setEditing(item)}>
                <Pencil />
              </IconAction>
              <IconAction label={`Apagar ${item.name}`} onClick={() => void remove(item)}>
                <Trash2 />
              </IconAction>
            </div>
          )}
        </ItemList>
        {editing && (
          <MestreItemForm
            channelId={channelId}
            item={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
          />
        )}
        {giving && <GiveToDialog table={table} item={giving} onClose={() => setGiving(null)} />}
      </DialogContent>
    </Dialog>
  )
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip content={label}>
      <Button size="icon-sm" variant="ghost" aria-label={label} onClick={onClick}>
        {children}
      </Button>
    </Tooltip>
  )
}
