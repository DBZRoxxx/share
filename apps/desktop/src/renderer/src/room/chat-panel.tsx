import {
  CHAT_TEXT_MAX,
  dayLabel,
  sameDay,
  type Attachment,
  type ChatMessage,
  type Gif,
} from '@share/shared/chat'
import { rollCommand } from '@share/shared/dice'
import { HERE } from '@share/shared/mentions'
import {
  ArrowDown,
  AtSign,
  Dices,
  File as FileIcon,
  ImagePlay,
  Lock,
  MessageCircle,
  Paperclip,
  Pencil,
  SendHorizontal,
  Smile,
  UploadCloud,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  Menu,
  MenuContent,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { formatBytes } from './attachments'
import { ImageViewer } from './chat-attachment'
import { chatPortraits, isGrouped } from './chat-authors'
import { MessageRow, Quote } from './chat-message'
import {
  useChatBackend,
  useChatState,
  type ChatSpeaking,
  type MentionTarget,
  type RollSuggestion,
} from './chat-context'
import type { ChatStore, StagedFile } from './chat-store'
import { NameAvatar } from './media-tile'
import { completeMention, mentionQueryAt, rankMentions } from './mention-suggest'
import { stageFiles } from './stage-files'
import { useTypers } from './typing'
import { TypingIndicator } from './typing-indicator'
import { EmojiPicker } from './emoji-picker'
import { GifPicker } from './gif-picker'

export function ChatPanel() {
  const messages = useChatState((s) => s.messages)
  const unsynced = useChatState((s) => s.unsynced)
  const highlight = useChatState((s) => s.highlight)
  const markRead = useChatState((s) => s.markRead)
  const chat = useChatBackend()
  const localIdentity = chat.me
  const listRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const lastCount = useRef(0)
  const [toDelete, setToDelete] = useState<ChatMessage | null>(null)
  const [viewing, setViewing] = useState<{ file: Attachment; url: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const typers = useTypers(chat.id, localIdentity)
  const typing = typers.people.length > 0

  const nameOf = useCallback(
    (identity: string) => {
      return (
        chat.nameOf(identity) ?? messages.find((m) => m.from === identity)?.fromName ?? 'Alguém'
      )
    },
    [chat, messages],
  )
  const openImage = useCallback((file: Attachment, url: string) => setViewing({ file, url }), [])

  // Reading the panel clears the badge (also when new messages arrive while open).
  useEffect(() => {
    if (!document.hidden) markRead()
  }, [messages, markRead])

  // Stick to the bottom unless the user scrolled up to read older messages.
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    const added = messages.length > lastCount.current
    const mine = messages.at(-1)?.from === localIdentity
    lastCount.current = messages.length
    if (atBottomRef.current || (added && mine)) {
      el.scrollTop = el.scrollHeight
    } else if (added) {
      setShowJump(true)
    }
  }, [messages, localIdentity])

  // Portal channels open at the first new message (marked with a line), once
  // the history is in; until then nothing counts as seen. A mesa's chat stays at
  // the end instead.
  const reading = chat.reading
  const [newFrom, setNewFrom] = useState<string | null>(null)
  const [positioned, setPositioned] = useState(!reading)
  useEffect(() => {
    if (!reading) return
    let cancelled = false
    void reading.ready.then(() => {
      if (cancelled) return
      requestAnimationFrame(() => {
        if (cancelled) return
        const list = listRef.current
        const first = reading.openAtEnd
          ? undefined
          : chat.store
              .getState()
              .messages.find(
                (m) => m.from !== chat.me && (reading.seqOf(m.payload.id) ?? 0) > reading.readSeq,
              )
        if (list && first) {
          setNewFrom(first.payload.id)
          const row = list.querySelector<HTMLElement>(
            `[data-msg="${CSS.escape(first.payload.id)}"]`,
          )
          if (row) {
            list.scrollTop +=
              row.getBoundingClientRect().top - list.getBoundingClientRect().top - 48
            atBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48
          }
        }
        setPositioned(true)
      })
    })
    return () => {
      cancelled = true
    }
    // Once per open chat: `reading` is fixed for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Tells what is on screen (on scroll, new messages and focus).
  const frame = useRef(0)
  const report = useCallback(() => {
    if (!reading || !positioned) return
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const list = listRef.current
      if (!list || document.hidden || !document.hasFocus()) return
      const box = list.getBoundingClientRect()
      const ids: string[] = []
      for (const row of list.querySelectorAll<HTMLElement>('[data-msg]')) {
        const r = row.getBoundingClientRect()
        // Seen: at least partly inside the visible part of the list.
        if (r.bottom > box.top + 4 && r.top < box.bottom - 4) ids.push(row.dataset.msg!)
      }
      reading.onView(ids, atBottomRef.current)
    })
  }, [reading, positioned])
  useEffect(() => {
    report()
  }, [messages, report])
  useEffect(() => {
    window.addEventListener('focus', report)
    document.addEventListener('visibilitychange', report)
    return () => {
      window.removeEventListener('focus', report)
      document.removeEventListener('visibilitychange', report)
      cancelAnimationFrame(frame.current)
    }
  }, [report])

  // The typing indicator makes room under the last message: keep it in view.
  useLayoutEffect(() => {
    const el = listRef.current
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight
  }, [typing])

  // Images grow when they load: keep the bottom in view.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) el.scrollTop = el.scrollHeight
    })
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [messages])

  // Reply quote clicked: bring the original into view and flash it.
  useEffect(() => {
    if (!highlight) return
    listRef.current
      ?.querySelector(`[data-msg="${CSS.escape(highlight)}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => chat.store.getState().setHighlight(null), 1600)
    return () => clearTimeout(t)
  }, [highlight, chat])

  const onScroll = () => {
    const el = listRef.current
    if (!el) return
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    if (atBottomRef.current) setShowJump(false)
    report()
  }

  const jump = () => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    setShowJump(false)
  }

  const portraits = useMemo(
    () => chatPortraits(messages, chat.portraits),
    [messages, chat.portraits],
  )
  const rows: ReactNode[] = []
  messages.forEach((m, i) => {
    const prev = messages[i - 1]
    if (!prev || !sameDay(prev.payload.ts, m.payload.ts)) {
      rows.push(<DaySeparator key={`day-${m.payload.id}`} ts={m.payload.ts} />)
    }
    if (m.payload.id === newFrom) rows.push(<NewSeparator key="new-messages" />)
    rows.push(
      <MessageRow
        key={m.payload.id}
        message={m}
        own={m.from === localIdentity}
        grouped={isGrouped(prev, m)}
        localIdentity={localIdentity}
        highlighted={highlight === m.payload.id}
        unsynced={unsynced.has(m.payload.id)}
        onDelete={setToDelete}
        onOpenImage={openImage}
        nameOf={nameOf}
        portrait={m.as ? (portraits.get(m.as.id) ?? null) : null}
      />,
    )
  })

  return (
    <div
      className="scroll-host relative flex min-h-0 flex-1 flex-col"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes('Files')) setDragging(true)
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        setDragging(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        if (chat.canAttach === false) {
          toast('Você não pode enviar arquivos aqui.')
          return
        }
        stageFiles(chat.store, [...e.dataTransfer.files])
      }}
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={onScroll}
          className={cn(
            'scrollbar-on-hover h-full overflow-y-auto px-3 pt-3 select-text',
            typing ? 'pb-8' : 'pb-2',
          )}
          role="log"
          aria-live="polite"
          aria-label="Mensagens do chat"
        >
          {messages.length === 0 ? (
            <div className="text-muted flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-sm">
              <MessageCircle className="size-8 opacity-60" aria-hidden="true" />
              <p>Nenhuma mensagem ainda.</p>
              <p className="text-xs">
                Mande um oi, um emoji ou um GIF. Para enviar um print, cole com Ctrl+V.
              </p>
            </div>
          ) : (
            rows
          )}
        </div>
        <TypingIndicator summary={typers} />
        {showJump && (
          <button
            type="button"
            onClick={jump}
            className={cn(
              'bg-accent hover:bg-accent-hover animate-fade-in text-accent-fg absolute bottom-3 z-20 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium shadow-lg',
              // Someone typing sits on the left: step aside to the right.
              typing ? 'right-3' : 'left-1/2 -translate-x-1/2',
            )}
          >
            <ArrowDown className="size-3.5" /> Novas mensagens
          </button>
        )}
      </div>
      <Composer />

      {dragging && (
        <div className="border-accent bg-bg/85 animate-fade-in pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm">
          <UploadCloud className="text-accent size-8" />
          Solte para anexar (até 100 MB)
        </div>
      )}

      <DeleteDialog message={toDelete} onClose={() => setToDelete(null)} />
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

/** Where the new messages start, when a channel opens with some. */
function NewSeparator() {
  return (
    <div className="my-2 flex items-center gap-2" role="separator" aria-label="Novas mensagens">
      <span className="bg-danger/70 h-px flex-1" />
      <span className="bg-danger rounded px-1.5 text-[10px] leading-4 font-bold tracking-wide text-white uppercase">
        Novas
      </span>
    </div>
  )
}

function DaySeparator({ ts }: { ts: number }) {
  return (
    <div className="my-3 flex items-center gap-3 first:mt-0" role="separator">
      <span className="bg-border h-px flex-1" />
      <span className="bg-surface-2 text-muted rounded-full px-2.5 py-0.5 text-[11px] font-medium">
        {dayLabel(ts)}
      </span>
      <span className="bg-border h-px flex-1" />
    </div>
  )
}

function DeleteDialog({ message, onClose }: { message: ChatMessage | null; onClose: () => void }) {
  const chat = useChatBackend()
  return (
    <Dialog open={!!message} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="Apagar mensagem?"
        description={`Ela será apagada para todos ${chat.audience}. Não dá para desfazer.`}
        className="w-[min(420px,calc(100vw-2rem))]"
      >
        <div className="flex justify-end gap-2 px-6 pb-5">
          <DialogClose asChild>
            <Button variant="ghost" autoFocus>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            variant="danger"
            onClick={() => {
              if (message) chat.actions.remove(message)
              onClose()
            }}
          >
            Apagar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Composer() {
  const chat = useChatBackend()
  const draft = useChatState((s) => s.draft)
  const editing = useChatState((s) => s.editing)
  const replyTo = useChatState((s) => s.replyTo)
  const staged = useChatState((s) => s.staged)
  const ref = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [gifOpen, setGifOpen] = useState(false)
  const value = editing ? editing.text : draft

  const setValue = (text: string) => {
    const state = chat.store.getState()
    if (state.editing) state.setEditing({ ...state.editing, text })
    else state.setDraft(text)
  }

  // Auto-grow up to ~6 lines.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    // Empty, it is one line: the placeholder is cut with "…" instead of growing it.
    if (!value) return
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [value])

  // Focus when the panel opens, and when starting a reply or an edit.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    if (editing) el.setSelectionRange(el.value.length, el.value.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, replyTo?.id])

  const submit = () => {
    const state = chat.store.getState()
    const text = value.trim()
    if (state.editing) {
      const target = state.messages.find((m) => m.payload.id === state.editing!.id)
      if (target && (text || target.payload.kind === 'file')) chat.actions.edit(target, text)
      state.setEditing(null)
      return
    }
    if (state.staged.length) {
      const files = state.staged
      chat.store.setState({ staged: [] })
      state.setDraft('')
      state.setReplyTo(null)
      void chat.actions.sendFiles(files, text, state.replyTo).finally(() => {
        for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview)
      })
      return
    }
    if (!text) return
    // `/r 1d20+5 Ataque` rolls at the mesa instead of sending text.
    const command = chat.roll ? rollCommand(text) : null
    if (command && 'problem' in command) {
      toast.error(`${command.problem}.`, {
        description: 'Exemplos: /r 1d20+5 Ataque, /r 2d20kh, /r 6d10cs>=8',
      })
      return
    }
    if (command && chat.roll) {
      void chat.roll.run(command.expr, command.label)
      state.setDraft('')
      return
    }
    chat.actions.sendText(text, state.replyTo)
    state.setDraft('')
    state.setReplyTo(null)
  }

  const editLast = () => {
    const state = chat.store.getState()
    const me = chat.me
    const last = [...state.messages]
      .reverse()
      .find(
        (m) =>
          m.from === me && !m.deleted && (m.payload.kind === 'text' || m.payload.kind === 'file'),
      )
    if (!last) return false
    const text = 'text' in last.payload ? (last.payload.text ?? '') : ''
    state.setEditing({ id: last.payload.id, text })
    return true
  }

  const insertEmoji = (emoji: string) => {
    const el = ref.current
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    setValue((value.slice(0, start) + emoji + value.slice(end)).slice(0, CHAT_TEXT_MAX))
    requestAnimationFrame(() => {
      el?.focus()
      const caret = start + emoji.length
      el?.setSelectionRange(caret, caret)
    })
  }

  const pickGif = (gif: Gif, query: string) => {
    setGifOpen(false)
    chat.actions.sendGif(gif, query, chat.store.getState().replyTo)
    chat.store.getState().setReplyTo(null)
    ref.current?.focus()
  }

  // Typing `/r` offers rolls to fill in (arrows choose, Tab or a click fills).
  const rolling =
    !!chat.roll && !editing && /^\/r(oll)?(\s|$)/i.test(value) && !value.includes('\n')
  const query = value
    .replace(/^\/r(oll)?\s*/i, '')
    .trim()
    .toLowerCase()
  const suggestions = rolling
    ? (chat.roll?.suggestions ?? [])
        .filter(
          (s) =>
            !query ||
            `${s.label} ${s.hint ?? ''}`.toLowerCase().includes(query) ||
            s.expr.toLowerCase().startsWith(query),
        )
        .slice(0, 12)
    : []
  const [active, setActive] = useState(-1)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const showRolls = suggestions.length > 0 && dismissed !== value

  // Typing `@` offers @here and the Portal's members (arrows choose, Enter or Tab fills).
  const [caret, setCaret] = useState(0)
  const mentionAt = chat.mentionPeople && !rolling ? mentionQueryAt(value, caret) : null
  const mentionOptions: MentionOption[] = mentionAt
    ? [
        ...(chat.canMentionHere !== false && HERE.startsWith(mentionAt.query.toLocaleLowerCase())
          ? [{ kind: 'here' as const, nickname: HERE }]
          : []),
        ...rankMentions(
          (chat.mentionPeople ?? []).filter((p) => p.id !== chat.me),
          mentionAt.query,
        ).map((person) => ({ kind: 'person' as const, nickname: person.nickname, person })),
      ].slice(0, 8)
    : []
  const mentionKey = mentionAt ? `@${mentionAt.start}:${value}` : null
  const showMentions = !showRolls && mentionOptions.length > 0 && dismissed !== mentionKey
  const mentionActive = Math.min(Math.max(active, 0), mentionOptions.length - 1)
  const fillMention = (option: MentionOption) => {
    if (!mentionAt) return
    const next = completeMention(value, mentionAt, option.nickname)
    setValue(next.text.slice(0, CHAT_TEXT_MAX))
    setActive(-1)
    setCaret(next.caret)
    requestAnimationFrame(() => {
      const el = ref.current
      el?.focus()
      el?.setSelectionRange(next.caret, next.caret)
    })
  }
  const fill = (s: RollSuggestion) => {
    setValue(`/r ${s.expr} ${s.label}`)
    setActive(-1)
    requestAnimationFrame(() => {
      const el = ref.current
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
    })
  }

  const remaining = CHAT_TEXT_MAX - value.length
  const canSend =
    !!value.trim() || staged.length > 0 || (!!editing && editingFile(chat.store, editing.id))

  // Read-only here (editing one's own messages still works).
  if (chat.canSend === false && !editing) {
    return (
      <div className="border-border border-t p-3">
        <p className="border-border bg-surface-2/60 text-muted flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm">
          <Lock className="size-4 shrink-0" /> Você não pode enviar mensagens neste canal.
        </p>
      </div>
    )
  }
  const canAttach = chat.canAttach !== false

  return (
    <div className="border-border relative border-t p-3">
      {showRolls && (
        <div
          role="listbox"
          aria-label="Rolagens"
          className="border-border bg-surface-2 absolute right-3 bottom-full left-3 z-20 mb-1 overflow-hidden rounded-xl border shadow-xl"
        >
          <p className="text-muted border-border flex items-center gap-1.5 border-b px-3 py-1.5 text-[11px]">
            <Dices className="size-3.5" /> Rolar dados · Enter rola · Tab completa
          </p>
          <ul className="max-h-64 overflow-y-auto p-1">
            {suggestions.map((s, i) => (
              <li key={`${s.expr}${s.label}${s.hint ?? ''}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => fill(s)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm',
                    i === active ? 'bg-surface-3' : 'hover:bg-surface-3',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {s.label}
                    {s.hint && <span className="text-muted ml-1.5 text-xs">{s.hint}</span>}
                  </span>
                  <span className="text-muted font-mono text-xs">{s.expr}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {showMentions && (
        <div
          role="listbox"
          aria-label="Mencionar"
          className="border-border bg-surface-2 absolute right-3 bottom-full left-3 z-20 mb-1 overflow-hidden rounded-xl border shadow-xl"
        >
          <p className="text-muted border-border flex items-center gap-1.5 border-b px-3 py-1.5 text-[11px]">
            <AtSign className="size-3.5" /> Mencionar · Enter ou Tab completa · Esc fecha
          </p>
          <ul className="max-h-64 overflow-y-auto p-1">
            {mentionOptions.map((option, i) => (
              <li key={option.kind === 'here' ? HERE : option.person.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === mentionActive}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => fillMention(option)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm',
                    i === mentionActive ? 'bg-surface-3' : 'hover:bg-surface-3',
                  )}
                >
                  {option.kind === 'here' ? (
                    <>
                      <span className="bg-accent/15 text-accent flex size-7 shrink-0 items-center justify-center rounded-full">
                        <AtSign className="size-3.5" />
                      </span>
                      <span className="font-medium">@here</span>
                      <span className="text-muted ml-auto text-xs">Avisa todos do Portal</span>
                    </>
                  ) : (
                    <>
                      <NameAvatar
                        seed={option.person.id}
                        name={option.person.nickname}
                        size="xs"
                        src={option.person.avatarUrl}
                      />
                      <span className="min-w-0 truncate font-medium">{option.person.nickname}</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {editing && (
        <ComposerBar
          onClose={() => chat.store.getState().setEditing(null)}
          closeLabel="Cancelar edição (Esc)"
        >
          <span className="text-accent flex items-center gap-1.5 text-xs font-semibold">
            <Pencil className="size-3.5" /> Editando mensagem
          </span>
        </ComposerBar>
      )}
      {replyTo && !editing && (
        <ComposerBar
          onClose={() => chat.store.getState().setReplyTo(null)}
          closeLabel="Cancelar resposta"
        >
          <Quote replyTo={replyTo} compact />
        </ComposerBar>
      )}
      {staged.length > 0 && !editing && <StagedTray staged={staged} />}

      <div className="border-border bg-surface-2 focus-within:border-accent flex items-end gap-1 rounded-2xl border p-1.5 transition-colors">
        {!editing && chat.speaking && <SpeakAs speaking={chat.speaking} />}
        {!editing && canAttach && (
          <ComposerButton
            label="Anexar arquivo (até 100 MB)"
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip />
          </ComposerButton>
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            stageFiles(chat.store, [...(e.target.files ?? [])])
            e.target.value = ''
            ref.current?.focus()
          }}
        />
        <textarea
          ref={ref}
          rows={1}
          value={value}
          maxLength={CHAT_TEXT_MAX}
          onChange={(e) => {
            setValue(e.target.value)
            setCaret(e.target.selectionStart)
            setActive(-1)
            // Editing an old message is not writing a new one.
            if (e.target.value.trim() && !chat.store.getState().editing) chat.actions.typing()
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onPaste={(e) => {
            const files = [...e.clipboardData.files]
            if (!files.length || editing || !canAttach) return
            e.preventDefault()
            stageFiles(chat.store, files)
          }}
          onKeyDown={(e) => {
            if (showMentions) {
              const n = mentionOptions.length
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setActive((mentionActive + step + n) % n)
                return
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault()
                fillMention(mentionOptions[mentionActive]!)
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setDismissed(mentionKey)
                setActive(-1)
                return
              }
            }
            if (showRolls) {
              const n = suggestions.length
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setActive((a) => (a < 0 ? (step > 0 ? 0 : n - 1) : (a + step + n) % n))
                return
              }
              if (e.key === 'Tab') {
                e.preventDefault()
                fill(suggestions[Math.max(0, Math.min(active, n - 1))]!)
                return
              }
              if (e.key === 'Enter' && !e.shiftKey && active >= 0 && active < n) {
                e.preventDefault()
                fill(suggestions[active]!)
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setDismissed(value)
                setActive(-1)
                return
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            } else if (e.key === 'Escape') {
              const state = chat.store.getState()
              if (state.editing) state.setEditing(null)
              else if (state.replyTo) state.setReplyTo(null)
              else if (state.staged.length) state.unstage()
              else return
              e.preventDefault()
              e.stopPropagation()
            } else if (e.key === 'ArrowUp' && !value && !staged.length && !editing) {
              if (editLast()) e.preventDefault()
            }
          }}
          placeholder={
            editing ? 'Editar mensagem' : staged.length ? 'Legenda (opcional)' : chat.placeholder
          }
          aria-label={chat.placeholder}
          className="placeholder:text-muted max-h-[140px] min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-5 outline-none placeholder:truncate"
        />
        <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
          <ComposerButton label="Emojis" as={PopoverTrigger}>
            <Smile />
          </ComposerButton>
          <PopoverContent side="top" align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
            <EmojiPicker onPick={insertEmoji} />
          </PopoverContent>
        </Popover>
        {!editing && !staged.length && (
          <Popover open={gifOpen} onOpenChange={setGifOpen}>
            <ComposerButton label="GIFs" as={PopoverTrigger}>
              <ImagePlay />
            </ComposerButton>
            <PopoverContent side="top" align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
              <GifPicker onPick={pickGif} />
            </PopoverContent>
          </Popover>
        )}
        <ComposerButton
          label={editing ? 'Salvar (Enter)' : 'Enviar (Enter)'}
          onClick={submit}
          disabled={!canSend}
          primary
        >
          <SendHorizontal />
        </ComposerButton>
      </div>
      {remaining < 200 && (
        <p
          className={cn('mt-1 text-right text-xs', remaining < 20 ? 'text-warning' : 'text-muted')}
        >
          {remaining}
        </p>
      )}
    </div>
  )
}

/** At a mesa: who the user writes and rolls as, and choosing another of their characters. */
function SpeakAs({ speaking }: { speaking: ChatSpeaking }) {
  const chat = useChatBackend()
  const { current, characters, mayBeSelf, choose } = speaking
  const self = chat.myName ?? 'Você'
  const label = `Falando como ${current?.name ?? self}`
  return (
    <Menu>
      <Tooltip content={label}>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="hover:bg-surface-3 data-[state=open]:bg-surface-3 flex size-8 shrink-0 items-center justify-center rounded-xl transition-colors"
          >
            {current ? (
              <NameAvatar
                seed={current.id}
                name={current.name}
                size="xs"
                src={current.portraitUrl}
              />
            ) : (
              <NameAvatar seed={chat.me} name={self} size="xs" />
            )}
          </button>
        </MenuTrigger>
      </Tooltip>
      <MenuContent side="top" align="start" className="max-h-80 max-w-72 overflow-y-auto">
        <MenuLabel>Falar e rolar como</MenuLabel>
        <MenuRadioGroup
          value={current?.id ?? ''}
          onValueChange={(id) => id !== (current?.id ?? '') && choose(id || null)}
        >
          {mayBeSelf && (
            <MenuRadioItem value="">
              <NameAvatar seed={chat.me} name={self} size="xs" />
              <span className="ml-2.5 min-w-0">
                <span className="block truncate">{self}</span>
                <span className="text-muted block text-xs">Mestre</span>
              </span>
            </MenuRadioItem>
          )}
          {characters.map((c) => (
            <MenuRadioItem key={c.id} value={c.id}>
              <NameAvatar seed={c.id} name={c.name} size="xs" src={c.portraitUrl} />
              <span className="ml-2.5 min-w-0 truncate">{c.name}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}

type MentionOption =
  { kind: 'here'; nickname: string } | { kind: 'person'; nickname: string; person: MentionTarget }

function editingFile(store: ChatStore, id: string): boolean {
  return store.getState().messages.find((m) => m.payload.id === id)?.payload.kind === 'file'
}

function ComposerBar({
  children,
  onClose,
  closeLabel,
}: {
  children: ReactNode
  onClose: () => void
  closeLabel: string
}) {
  return (
    <div className="animate-fade-in mb-2 flex items-center gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
        className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

function StagedTray({ staged }: { staged: StagedFile[] }) {
  const unstage = useChatState((s) => s.unstage)
  return (
    <div className="animate-fade-in mb-2 flex gap-2 overflow-x-auto pb-1">
      {staged.map((s) => (
        <div
          key={s.key}
          className="border-border bg-surface-2 relative shrink-0 overflow-hidden rounded-xl border"
        >
          {s.preview ? (
            <img src={s.preview} alt={s.file.name} className="h-24 max-w-40 object-cover" />
          ) : (
            <div className="flex h-24 w-40 flex-col justify-center gap-1 p-3">
              <FileIcon className="text-muted size-6" />
              <p className="truncate text-xs font-medium" title={s.file.name}>
                {s.file.name}
              </p>
              <p className="text-muted text-[11px]">{formatBytes(s.file.size)}</p>
            </div>
          )}
          <button
            type="button"
            aria-label={`Remover ${s.file.name}`}
            onClick={() => unstage(s.key)}
            className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}

function ComposerButton({
  label,
  children,
  onClick,
  disabled,
  primary,
  as: Wrapper,
}: {
  label: string
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  primary?: boolean
  as?: typeof PopoverTrigger
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-40 [&_svg]:size-[18px]',
        primary
          ? 'bg-accent hover:bg-accent-hover disabled:text-muted text-accent-fg disabled:bg-transparent'
          : 'text-muted hover:bg-surface-3 hover:text-fg data-[state=open]:bg-surface-3 data-[state=open]:text-fg',
      )}
    >
      {children}
    </button>
  )
  const trigger = Wrapper ? <Wrapper asChild>{button}</Wrapper> : button
  return <Tooltip content={label}>{trigger}</Tooltip>
}
