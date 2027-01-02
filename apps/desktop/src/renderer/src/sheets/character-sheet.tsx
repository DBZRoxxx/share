import {
  CHARACTER_STATUS_LABEL,
  evaluateSheet,
  isInventory,
  isStatic,
  listRows,
  quantityColumn,
  type CharacterData,
  type CharacterResponse,
  type CharacterStatus,
  type FieldValue,
  type ListField,
  type SheetField,
  type SheetLayout,
} from '@share/shared/sheet'
import type { RollMode, TableDetail } from '@share/shared/table'
import {
  Check,
  Copy,
  Loader2,
  MoreHorizontal,
  Send,
  Trash2,
  Undo2,
  UserRound,
  UserRoundPlus,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from '@/components/ui/primitives'
import { PickItemDialog } from '@/items/give-item'
import { uploadItemImage } from '@/items/item-image'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { rollSummary } from '@/room/roll-summary'
import { useAuth } from '@/stores/auth'
import { useSheets } from '@/stores/sheets'
import { openSheets } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'
import { rollAtTable } from '@/table/table-rolls'
import { isFaithful, useSheetBackgrounds } from './backgrounds'
import { sheetImage } from './sheet-image'
import { boxStyle, FieldBody, SheetPaper } from './sheet-view'
import { useFitScale } from './use-fit'

/** Who may see a roll from the sheet: for the Mestre, "para o Mestre" is the same as "oculta". */
const ROLL_MODES: readonly RollMode[] = ['self', 'gm', 'public']
const MESTRE_ROLL_MODES: readonly RollMode[] = ['self', 'public']
const ROLL_SEEN: Record<RollMode, string> = {
  self: 'só você vê',
  gm: 'só você e o Mestre veem',
  public: 'enviado à mesa',
}

const useAuthId = () => useAuth((s) => s.profile?.id ?? '')

const errorText = (e: unknown, fallback = 'Não deu certo.') =>
  e instanceof Error ? e.message : fallback

export const STATUS_STYLE: Record<CharacterStatus, string> = {
  draft: 'bg-surface-2 text-muted',
  pending: 'bg-warning/15 text-warning',
  approved: 'bg-success/15 text-success',
  returned: 'bg-danger/15 text-danger',
}

export function StatusChip({ status, className }: { status: CharacterStatus; className?: string }) {
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap uppercase',
        STATUS_STYLE[status],
        className,
      )}
    >
      {CHARACTER_STATUS_LABEL[status]}
    </span>
  )
}

/**
 * A character (B11): header with status and approval, then the sheet itself,
 * filled in place.
 */
export function CharacterSheet({ id, onDeleted }: { id: string; onDeleted?: () => void }) {
  const response = useSheets((s) => s.characters[id] ?? null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void useSheets
      .getState()
      .loadCharacter(id)
      .then((r) => setFailed(!r))
  }, [id])

  if (!response) {
    return (
      <div className="text-muted flex flex-1 items-center justify-center text-sm">
        {failed ? (
          'Personagem não encontrado.'
        ) : (
          <Loader2 className="text-accent size-6 animate-spin" />
        )}
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CharacterHeader response={response} onDeleted={onDeleted} />
      <SheetFill key={response.character.id} response={response} />
    </div>
  )
}

function CharacterHeader({
  response,
  onDeleted,
}: {
  response: CharacterResponse
  onDeleted?: () => void
}) {
  const { character: c, template, isMestre } = response
  const isOwner = c.ownerId === useAuthId()
  const table = useTables((s) => s.details[c.channelId] ?? null)
  const owner = table?.members.find((m) => m.userId === c.ownerId) ?? null
  // The Mestre's own characters need nobody's approval.
  const ofMestre = owner?.tag === 'mestre'
  const inPlay = owner?.characterId === c.id
  const [handing, setHanding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [returning, setReturning] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const act = async (fn: () => Promise<CharacterResponse>, done?: string) => {
    setBusy(true)
    try {
      useSheets.getState().setCharacter(await fn())
      if (done) toast(done)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const duplicate = async () => {
    setBusy(true)
    try {
      const copy = await sheetApi.duplicateCharacter(c.id)
      const store = useSheets.getState()
      store.setCharacter(copy)
      await store.loadTableCharacters(c.channelId)
      openSheets(c.channelId, copy.character.id)
      toast(`${copy.character.name} foi criado.`)
    } catch (e) {
      toast.error(errorText(e, 'Não deu para duplicar a ficha.'))
    } finally {
      setBusy(false)
    }
  }
  const putInPlay = async () => {
    try {
      useTables.getState().set(await sheetApi.putInPlay(c.id))
      toast(ofMestre ? `Você fala como ${c.name}.` : `${c.name} está em jogo.`)
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  const remove = async () => {
    try {
      await sheetApi.deleteCharacter(c.id)
      useSheets.getState().dropCharacter(c.id)
      toast(`${c.name} foi apagado.`)
      onDeleted?.()
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  return (
    <header className="border-border flex shrink-0 flex-col gap-2 border-b px-6 py-3">
      <div className="flex items-center gap-3">
        <NameAvatar seed={c.id} name={c.name} size="md" src={c.portraitUrl} />
        <div className="min-w-0 flex-1">
          {isOwner || isMestre ? (
            <NameEditor response={response} />
          ) : (
            <p className="font-display truncate text-lg font-bold">{c.name}</p>
          )}
          <p className="text-muted truncate text-xs">
            {template.name} · v{template.version}
            {!isOwner && ` · de ${c.ownerName}`}
          </p>
        </div>
        {inPlay && (
          <span
            title={
              ofMestre
                ? 'Você fala e rola como este personagem no chat'
                : 'É o personagem no portrait e no chat'
            }
            className="bg-accent/15 text-accent rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap uppercase"
          >
            {ofMestre ? 'Falando como' : 'Em jogo'}
          </span>
        )}
        {!ofMestre && <StatusChip status={c.status} />}
        {isOwner && !ofMestre && (c.status === 'draft' || c.status === 'returned') && (
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() =>
              void act(
                () => sheetApi.submit(c.id),
                'Enviado ao Mestre. Você já pode jogar enquanto isso.',
              )
            }
          >
            <Send /> Enviar para aprovação
          </Button>
        )}
        {isMestre && !ofMestre && c.status === 'pending' && (
          <>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() =>
                void act(() => sheetApi.review(c.id, 'approve', ''), `${c.name} aprovado.`)
              }
            >
              <Check /> Aprovar
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReturning(true)}>
              <Undo2 /> Devolver
            </Button>
          </>
        )}
        {(isOwner || isMestre) && (
          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                aria-label="Mais ações"
                disabled={busy}
                className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </MenuTrigger>
            <MenuContent align="end">
              {(owner?.tag === 'jogador' || (ofMestre && isOwner)) && !inPlay && (
                <MenuItem onSelect={() => void putInPlay()}>
                  <UserRound /> {ofMestre ? 'Falar como' : 'Colocar em jogo'}
                </MenuItem>
              )}
              {isMestre && (
                <MenuItem onSelect={() => setHanding(true)}>
                  <UserRoundPlus /> Passar para…
                </MenuItem>
              )}
              <MenuItem onSelect={() => void duplicate()}>
                <Copy /> Duplicar
              </MenuItem>
              <MenuItem className="text-danger" onSelect={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" /> Apagar personagem
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </div>
      {c.status === 'returned' && c.reviewNote && (
        <p className="bg-danger/10 text-fg rounded-lg px-3 py-2 text-xs">
          <span className="text-danger font-semibold">O Mestre devolveu: </span>
          {c.reviewNote}
        </p>
      )}
      {c.status === 'pending' && isOwner && !isMestre && (
        <p className="text-muted text-xs">
          Com o Mestre para aprovação. Enquanto isso você já pode sentar à mesa e rolar.
        </p>
      )}
      {table && (
        <HandDialog
          open={handing}
          response={response}
          table={table}
          onClose={() => setHanding(false)}
        />
      )}
      <ReturnDialog
        open={returning}
        name={c.name}
        onClose={() => setReturning(false)}
        onSend={(note) =>
          act(
            () => sheetApi.review(c.id, 'return', note),
            `${c.name} voltou para ${c.ownerName}.`,
          ).then(() => setReturning(false))
        }
      />
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        {confirmDelete && (
          <DialogContent
            title={`Apagar ${c.name}?`}
            description={
              isOwner
                ? 'A ficha e tudo o que está nela somem. Não dá para desfazer.'
                : `A ficha é de ${c.ownerName}. Ela e tudo o que está nela somem para os dois. Não dá para desfazer.`
            }
          >
            <div className="flex justify-end gap-2 px-6 pb-6">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={() => void remove()}>
                Apagar
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </header>
  )
}

/** The Mestre picks who the character goes to: a Jogador of the mesa, or back to themselves. */
function HandDialog({
  open,
  response,
  table,
  onClose,
}: {
  open: boolean
  response: CharacterResponse
  table: TableDetail
  onClose: () => void
}) {
  const c = response.character
  const [busy, setBusy] = useState(false)
  const people = table.members.filter(
    (m) => m.userId !== c.ownerId && (m.tag === 'jogador' || m.userId === table.me?.userId),
  )
  const hand = async (userId: string, name: string) => {
    setBusy(true)
    try {
      const store = useSheets.getState()
      store.setCharacter(await sheetApi.setOwner(c.id, userId))
      void store.loadTableCharacters(c.channelId)
      void useTables.getState().load(c.channelId)
      toast(
        userId === table.me?.userId ? `${c.name} agora é seu.` : `${c.name} agora é de ${name}.`,
      )
      onClose()
    } catch (e) {
      toast.error(errorText(e, 'Não deu para passar a ficha.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <DialogContent
          title={`Passar ${c.name} para…`}
          description="A pessoa vê e edita a ficha, e move o token dela no mapa. Você continua vendo e editando."
          className="w-[min(440px,calc(100vw-2rem))]"
        >
          <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto px-4 pb-5">
            {people.map((m) => (
              <li key={m.userId}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void hand(m.userId, m.nickname)}
                  className="hover:bg-surface-2 flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left disabled:opacity-50"
                >
                  <NameAvatar seed={m.userId} name={m.nickname} size="sm" src={m.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {m.userId === table.me?.userId ? 'Você (Mestre)' : m.nickname}
                  </span>
                </button>
              </li>
            ))}
            {!people.length && (
              <p className="text-muted px-2 text-sm">
                A mesa ainda não tem Jogadores. Dê a tag de Jogador a alguém em Configurar a mesa.
              </p>
            )}
          </ul>
        </DialogContent>
      )}
    </Dialog>
  )
}

function NameEditor({ response }: { response: CharacterResponse }) {
  const c = response.character
  const [name, setName] = useState<string | null>(null)
  const commit = async () => {
    const next = name?.trim()
    setName(null)
    if (!next || next === c.name) return
    try {
      useSheets.getState().setCharacter(await sheetApi.patchCharacter(c.id, { name: next }))
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  return (
    <input
      aria-label="Nome do personagem"
      className="font-display hover:bg-surface-2 focus:bg-surface-2 -ml-1 w-full truncate rounded-md bg-transparent px-1 text-lg font-bold outline-none"
      value={name ?? c.name}
      maxLength={60}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setName(null)
      }}
    />
  )
}

function ReturnDialog({
  open,
  name,
  onClose,
  onSend,
}: {
  open: boolean
  name: string
  onClose: () => void
  onSend: (note: string) => Promise<void>
}) {
  const [note, setNote] = useState('')
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <DialogContent
          title={`Devolver ${name}`}
          description="Diga ao jogador o que precisa mudar."
        >
          <form
            className="flex flex-col gap-3 px-6 pb-6"
            onSubmit={(e) => {
              e.preventDefault()
              if (note.trim()) void onSend(note.trim())
            }}
          >
            <Input
              autoFocus
              value={note}
              maxLength={300}
              placeholder="Ex.: escolha a perícia do antecedente"
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                <X /> Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={!note.trim()}>
                Devolver
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}

const SAVE_DELAY_MS = 600

/**
 * The sheet, filled in place. Changes show at once and are saved in a batch a
 * moment later; what is still unsaved stays on top of what the server sends.
 */
function SheetFill({ response }: { response: CharacterResponse }) {
  const { character: c, template, isMestre } = response
  const layout = template.layout as SheetLayout
  const faithful = isFaithful(template)
  const backgrounds = useSheetBackgrounds(faithful ? template : null)
  const myId = useAuthId()
  const isOwner = c.ownerId === myId
  const [draft, setDraft] = useState<Record<string, FieldValue | null>>({})
  const pending = useRef<Record<string, FieldValue | null>>({})
  /**
   * The inventory lines taken out here and not saved yet. Any other line the
   * server has and we do not send is one just given, and stays.
   */
  const removed = useRef(new Set<string>())
  const [picking, setPicking] = useState<ListField | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    if (!Object.keys(patch).length) return
    pending.current = {}
    const removedRows = [...removed.current]
    sheetApi
      .patchCharacter(c.id, { data: patch, removedRows })
      .then((r) => {
        for (const row of removedRows) removed.current.delete(row)
        useSheets.getState().setCharacter(r)
        setDraft((d) => {
          const next = { ...d }
          for (const [k, v] of Object.entries(patch)) if (next[k] === v) delete next[k]
          return next
        })
      })
      .catch((e: unknown) => {
        toast.error(errorText(e, 'Não deu para salvar a ficha.'))
        setDraft((d) => {
          const next = { ...d }
          for (const k of Object.keys(patch)) delete next[k]
          return next
        })
      })
  }, [c.id])
  useEffect(() => flush, [flush])

  const data = useMemo(() => {
    const merged: CharacterData = { ...(c.data as CharacterData) }
    for (const [k, v] of Object.entries(draft)) {
      if (v === null) delete merged[k]
      else merged[k] = v
    }
    return merged
  }, [c.data, draft])
  const numbers = useMemo(() => {
    try {
      return evaluateSheet(layout, data)
    } catch {
      return {}
    }
  }, [layout, data])

  const change = (f: SheetField, value: FieldValue | null) => {
    const key = f.key
    if (isInventory(f)) {
      const kept = new Set(listRows(f, value ?? undefined).map((r) => r.id))
      for (const r of listRows(f, data[key])) if (!kept.has(r.id)) removed.current.add(r.id)
    }
    setDraft((d) => ({ ...d, [key]: value }))
    pending.current[key] = value
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  const mayEdit = (f: SheetField) =>
    !isStatic(f) && (f.editableBy === 'mestre' ? isMestre : isOwner || isMestre)

  const roll = async (label: string, expr: string, mode: RollMode = 'public') => {
    // Without the sheet's name: a Mestre may not want to say whose roll it is.
    const res = await rollAtTable(c.channelId, expr, label.slice(0, 80), mode)
    if (!res) return
    toast(`${label}: ${rollSummary(res.result).text}`, {
      description: `${res.result.detail?.expr ?? res.expr} · ${ROLL_SEEN[mode]}`,
    })
  }
  const uploadImage = async (key: string, file: File) => {
    try {
      useSheets
        .getState()
        .setCharacter(await sheetApi.uploadImage(c.id, key, await sheetImage(file)))
    } catch (e) {
      toast.error(errorText(e, 'Não deu para enviar a imagem.'))
    }
  }

  const { ref, scale } = useFitScale(layout.size.w, { padding: 64, max: 4 })
  return (
    <div ref={ref} className="bg-bg min-h-0 flex-1 overflow-auto">
      <div className="flex flex-col items-center gap-6 p-8">
        {Array.from({ length: layout.pages }, (_, page) => (
          <SheetPaper
            key={page}
            size={layout.size}
            scale={scale}
            background={faithful ? (backgrounds?.[page] ?? null) : null}
            aria-label={`Página ${page + 1}`}
          >
            {layout.fields
              .filter((f) => f.page === page)
              .map((f) => (
                <div key={f.id} style={boxStyle(f, scale)}>
                  <FieldBody
                    field={f}
                    value={data[f.key]}
                    numbers={numbers}
                    scale={scale}
                    bare={faithful}
                    handlers={{
                      editable: mayEdit(f),
                      onChange: (v) => change(f, v),
                      onRoll: (l, e, mode) => void roll(l, e, mode),
                      rollModes: isMestre ? MESTRE_ROLL_MODES : ROLL_MODES,
                      onImage: (file) => uploadImage(f.key, file),
                      onItemImage: (file) => uploadItemImage(c.channelId, file),
                      onPickItem:
                        isMestre && isInventory(f)
                          ? () => {
                              flush()
                              setPicking(f)
                            }
                          : undefined,
                    }}
                  />
                </div>
              ))}
          </SheetPaper>
        ))}
      </div>
      {picking && (
        <PickItemDialog
          channelId={c.channelId}
          character={c}
          field={picking.key}
          counted={!!quantityColumn(picking)}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  )
}
