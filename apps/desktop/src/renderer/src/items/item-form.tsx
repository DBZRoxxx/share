import type { TableItem, TableItemInput } from '@share/shared/items'
import { ITEM_NOTE_MAX, LIST_NAME_MAX } from '@share/shared/sheet'
import { ImagePlus, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Field, Input } from '@/components/ui/primitives'
import { itemApi } from '@/lib/item-api'
import { useItems } from '@/stores/items'
import { uploadItemImage } from './item-image'
import { ItemPicture } from './item-picture'

/**
 * An item's name, picture and description: one the Mestre keeps, or one in an
 * inventory. `onSave` closes it by resolving; failing, it stays open.
 */
export function ItemFormDialog({
  title,
  description,
  item,
  readOnly = false,
  onImage,
  onSave,
  onClose,
}: {
  title: string
  description?: string
  item: TableItemInput
  /** Only to read (someone who may not change the inventory). */
  readOnly?: boolean
  /** Keeps a picture; gives back its URL. */
  onImage?: (file: File) => Promise<string>
  onSave: (item: TableItemInput) => Promise<void> | void
  onClose: () => void
}) {
  const [name, setName] = useState(item.name)
  const [note, setNote] = useState(item.note)
  const [imageUrl, setImageUrl] = useState(item.imageUrl)
  const [sending, setSending] = useState(false)
  const [saving, setSaving] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const upload = async (picked: File) => {
    if (!onImage) return
    setSending(true)
    try {
      setImageUrl(await onImage(picked))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para enviar a imagem.')
    } finally {
      setSending(false)
    }
  }
  const save = async () => {
    if (!name.trim() || sending || saving) return
    setSaving(true)
    try {
      await onSave({ name: name.trim(), note: note.trim(), imageUrl })
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para salvar o item.')
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={title}
        description={description}
        className="w-[min(480px,calc(100vw-2rem))]"
      >
        <form
          className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-6"
          onSubmit={(e) => {
            // The form may be inside another one on the page's tree.
            e.preventDefault()
            e.stopPropagation()
            void save()
          }}
        >
          <div className="flex items-end gap-4">
            <div className="flex shrink-0 flex-col items-center gap-1">
              <button
                type="button"
                disabled={readOnly || sending || !onImage}
                aria-busy={sending}
                aria-label={imageUrl ? 'Trocar a imagem do item' : 'Escolher a imagem do item'}
                onClick={() => file.current?.click()}
                className="border-border enabled:hover:border-accent relative flex size-20 items-center justify-center overflow-hidden rounded-xl border"
              >
                {imageUrl || readOnly ? (
                  <ItemPicture
                    url={imageUrl}
                    name={name}
                    className="size-full rounded-none text-2xl"
                  />
                ) : (
                  <ImagePlus className="text-muted size-6" />
                )}
                {sending && (
                  <span className="bg-surface/70 absolute inset-0 flex items-center justify-center">
                    <Loader2 className="size-5 animate-spin" />
                  </span>
                )}
              </button>
              {imageUrl && !readOnly && (
                <button
                  type="button"
                  onClick={() => setImageUrl(null)}
                  className="text-muted hover:text-fg text-xs"
                >
                  Tirar imagem
                </button>
              )}
            </div>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                e.target.value = ''
                if (picked) void upload(picked)
              }}
            />
            <div className="min-w-0 flex-1 self-center">
              <Field label="Nome">
                <Input
                  autoFocus
                  value={name}
                  readOnly={readOnly}
                  maxLength={LIST_NAME_MAX}
                  placeholder="Ex.: Poção de cura"
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            </div>
          </div>
          <Field label="Descrição">
            <textarea
              value={note}
              readOnly={readOnly}
              rows={5}
              maxLength={ITEM_NOTE_MAX}
              placeholder={readOnly ? 'Sem descrição' : 'O que é, o que faz… (opcional)'}
              onChange={(e) => setNote(e.target.value)}
              className="border-border bg-surface-2 text-fg placeholder:text-muted focus:border-accent focus:ring-accent/30 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2"
            />
          </Field>
          {!readOnly && (
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={!name.trim() || sending || saving}>
                {saving && <Loader2 className="animate-spin" />} Salvar
              </Button>
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

const BLANK: TableItemInput = { name: '', note: '', imageUrl: null }

/** Creating an item, or changing one the Mestre keeps. */
export function MestreItemForm({
  channelId,
  item,
  onSaved,
  onClose,
}: {
  channelId: string
  /** Null: a new one. */
  item: TableItem | null
  onSaved?: (item: TableItem) => void
  onClose: () => void
}) {
  return (
    <ItemFormDialog
      title={item ? 'Editar item' : 'Novo item'}
      description={item ? 'Quem já recebeu este item continua com a versão antiga.' : undefined}
      item={item ?? BLANK}
      onImage={(file) => uploadItemImage(channelId, file)}
      onSave={async (next) => {
        const saved = item
          ? await itemApi.update(channelId, item.id, next)
          : await itemApi.create(channelId, next)
        useItems.getState().put(channelId, saved)
        onSaved?.(saved)
      }}
      onClose={onClose}
    />
  )
}
