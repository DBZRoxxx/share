import {
  canSendNote,
  TABLE_NOTE_MAX,
  TAG_LABEL,
  type TableDetail,
  type TableNote,
} from '@share/shared/table'
import { Feather, Loader2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { useTables } from '@/stores/tables'

const NO_NOTES: TableNote[] = []

/** Who the compose dialog writes to (null: closed). */
export const useNoteComposer = create<{ to: string[] | null }>()(() => ({ to: null }))
export const writeNote = (to: string[] = []) => useNoteComposer.setState({ to })

/**
 * Notes passed to the user at this mesa, as parchment cards in a corner:
 * the Mestre's whispers, answers, and the user's hidden rolls.
 */
export function NotesStack({ table, className }: { table: TableDetail; className?: string }) {
  const all = useTables((s) => s.notes[table.channelId] ?? NO_NOTES)
  const dismissed = useTables((s) => s.dismissed)
  const me = table.me?.userId
  const received = all.filter((n) => me && n.to.includes(me) && !dismissed[n.id]).slice(-4)

  useEffect(() => {
    void useTables.getState().loadNotes(table.channelId)
  }, [table.channelId])

  if (!received.length) return null
  return (
    <div
      className={cn(
        'pointer-events-none absolute z-20 flex flex-col gap-2',
        className ?? 'top-3 right-3 w-72',
      )}
    >
      {received.map((n) => (
        <article
          key={n.id}
          className="animate-scale-in bg-parchment text-ink pointer-events-auto rotate-[-0.6deg] rounded-lg p-3 shadow-xl shadow-black/40"
        >
          <header className="mb-1 flex items-center gap-2 text-xs font-semibold">
            <Feather className="size-3.5" /> Sussurro de {n.from.nickname}
            <button
              type="button"
              aria-label="Guardar bilhete"
              onClick={() => useTables.getState().dismiss(n.id)}
              className="ml-auto rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="size-3.5" />
            </button>
          </header>
          <p className="text-sm leading-snug whitespace-pre-wrap italic">{n.text}</p>
          {canSendNote(
            table.me,
            table.members.filter((m) => m.userId === n.from.id),
          ) && (
            <button
              type="button"
              onClick={() => writeNote([n.from.id])}
              className="mt-2 text-xs font-semibold underline-offset-2 hover:underline"
            >
              Responder em sussurro
            </button>
          )}
        </article>
      ))}
    </div>
  )
}

/** Writing a note: the Mestre picks anyone at the mesa; a Jogador writes to the Mestres. */
export function NoteComposer({ table }: { table: TableDetail }) {
  const to = useNoteComposer((s) => s.to)
  const close = () => useNoteComposer.setState({ to: null })
  return (
    <Dialog open={!!to} onOpenChange={(o) => !o && close()}>
      {to && (
        <DialogContent
          title="Sussurrar na mesa"
          description="Só quem você escolher vê o bilhete."
          className="w-[min(460px,calc(100vw-2rem))]"
        >
          <ComposerBody table={table} initial={to} onDone={close} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function ComposerBody({
  table,
  initial,
  onDone,
}: {
  table: TableDetail
  initial: string[]
  onDone: () => void
}) {
  const me = table.me
  const options = table.members.filter((m) => m.userId !== me?.userId && canSendNote(me, [m]))
  const [chosen, setChosen] = useState<string[]>(
    initial.length ? initial : options.length === 1 ? [options[0]!.userId] : [],
  )
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true)
    try {
      await tableApi.note(table.channelId, chosen, text.trim())
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para mandar o bilhete.')
      setBusy(false)
    }
  }

  if (!options.length) {
    return (
      <p className="text-muted px-6 pb-6 text-sm">
        Não há ninguém para quem você possa sussurrar agora.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Para quem">
        {options.map((m) => {
          const on = chosen.includes(m.userId)
          return (
            <button
              key={m.userId}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setChosen((list) =>
                  on ? list.filter((id) => id !== m.userId) : [...list, m.userId],
                )
              }
              className={cn(
                'border-border flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm',
                on ? 'border-accent bg-accent/15' : 'hover:bg-surface-2',
              )}
            >
              <NameAvatar seed={m.userId} name={m.nickname} size="xs" src={m.avatarUrl} />
              {m.nickname}
              <span className="text-muted text-[10px]">{TAG_LABEL[m.tag]}</span>
            </button>
          )
        })}
      </div>
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        maxLength={TABLE_NOTE_MAX}
        placeholder="Você sente uma corrente de ar fria vindo da parede leste…"
        className="border-border bg-parchment text-ink font-display placeholder:text-ink/50 focus:ring-accent/40 w-full resize-none rounded-xl border p-3 text-sm outline-none focus:ring-2"
      />
      <Button
        variant="primary"
        disabled={busy || !chosen.length || !text.trim()}
        onClick={() => void send()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Feather />} Sussurrar
      </Button>
    </div>
  )
}
