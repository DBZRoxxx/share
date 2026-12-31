import {
  isEmojiOnly,
  isImageMime,
  type Attachment,
  type ChatMessage,
  type Gif,
  type ReplyTo,
} from '@share/shared/chat'
import { firstPreviewUrl, URL_RE } from '@share/shared/link-preview'
import { findMentions, splitMentions } from '@share/shared/mentions'
import {
  Ban,
  Check,
  Clock3,
  Copy,
  Download,
  Image as ImageIcon,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  SmilePlus,
  Trash2,
} from 'lucide-react'
import { Fragment, memo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { cn, hueFor } from '@/lib/utils'
import { saveAttachment, useAttachments } from './attachments'
import { FileAttachment, ImageAttachment } from './chat-attachment'
import { replyQuote, useChatBackend, useChatState } from './chat-context'
import { openUserCard } from '@/components/user-card'
import { UserHoverCard } from '@/components/user-hover-card'
import { EmojiPicker } from './emoji-picker'
import { LinkPreviewCard } from './link-preview-card'
import { RollCard } from './roll-card'
import { NameAvatar } from './media-tile'

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const fullFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeStyle: 'short' })

function linkify(text: string): ReactNode[] {
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="text-accent break-all underline-offset-2 hover:underline"
      >
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  )
}

/** Text with links, and `@mentions` of people who can be mentioned here (and `@here`). */
function richText(text: string, mentionable: readonly string[] | undefined): ReactNode[] {
  if (!mentionable) return linkify(text)
  return splitMentions(text, mentionable).map((part, i) =>
    part.kind === 'mention' ? (
      <span key={i} className="bg-accent/20 text-accent rounded px-0.5 font-medium">
        {part.text}
      </span>
    ) : (
      <Fragment key={i}>{linkify(part.text)}</Fragment>
    ),
  )
}

/** Whether a message (not one's own) calls the local person: `@here` or their nickname. */
function callsMe(
  message: ChatMessage,
  own: boolean,
  myName: string | undefined,
  mentionable: readonly string[] | undefined,
): boolean {
  if (own || !myName || message.deleted) return false
  const { payload } = message
  const text =
    payload.kind === 'text' ? payload.text : payload.kind === 'file' ? payload.text : null
  if (!text?.includes('@')) return false
  const { here, names } = findMentions(text, mentionable ?? [myName])
  const me = myName.toLocaleLowerCase()
  return here || [...names].some((n) => n.toLocaleLowerCase() === me)
}

const authorColor = (seed: string) => `hsl(${hueFor(seed)} 70% 68%)`

export interface MessageRowProps {
  message: ChatMessage
  own: boolean
  grouped: boolean
  localIdentity: string
  highlighted: boolean
  unsynced: boolean
  onDelete: (m: ChatMessage) => void
  onOpenImage: (file: Attachment, url: string) => void
  /** Display names of people in the room, for reaction tooltips. */
  nameOf: (identity: string) => string
  /** The picture of the character it was sent as (at a mesa). */
  portrait: string | null
}

export const MessageRow = memo(function MessageRow({
  message,
  own,
  grouped,
  localIdentity,
  highlighted,
  unsynced,
  onDelete,
  onOpenImage,
  nameOf,
  portrait,
}: MessageRowProps) {
  const chat = useChatBackend()
  const { payload, as } = message
  const author = as?.name ?? message.fromName
  const [menuOpen, setMenuOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState(false)
  const toolbarVisible = menuOpen || reactOpen
  const deleted = !!message.deleted
  const mentionsMe = callsMe(message, own, chat.myName, chat.mentionable)
  const previewUrl = deleted ? null : firstPreviewUrl(textOf(message))

  const meta = (
    <MessageMeta
      ts={payload.ts}
      edited={!!message.editedAt && !deleted}
      own={own}
      unsynced={unsynced}
      withTime={!grouped}
    />
  )
  // The first message of a group shows it in the header, next to the name.
  const inlineMeta = grouped ? meta : null

  let body: ReactNode
  if (deleted) {
    body = (
      <p className="text-muted flex flex-wrap items-center gap-1.5 text-sm italic">
        <Ban className="size-3.5" /> {own ? 'Você apagou esta mensagem' : 'Mensagem apagada'}
        {inlineMeta}
      </p>
    )
  } else if (payload.kind === 'text') {
    const big = isEmojiOnly(payload.text)
    body = (
      <p
        className={cn(
          'text-fg/95 break-words whitespace-pre-wrap',
          big ? 'text-3xl leading-tight' : 'text-sm leading-relaxed',
        )}
      >
        {richText(payload.text, chat.mentionable)}
        {big && inlineMeta ? <span className="block">{inlineMeta}</span> : inlineMeta}
      </p>
    )
  } else if (payload.kind === 'gif') {
    body = (
      <>
        <GifMessage gif={payload.gif} />
        {inlineMeta && <div>{inlineMeta}</div>}
      </>
    )
  } else if (payload.kind === 'roll') {
    body = (
      <>
        <RollCard roll={payload} by={author} own={own} />
        {inlineMeta && <div>{inlineMeta}</div>}
      </>
    )
  } else {
    const uploaded = !!message.uploaded
    body = (
      <>
        {isImageMime(payload.file.mime) ? (
          <ImageAttachment file={payload.file} uploaded={uploaded} own={own} onOpen={onOpenImage} />
        ) : (
          <FileAttachment file={payload.file} uploaded={uploaded} own={own} />
        )}
        {payload.text ? (
          <p className="text-fg/95 mt-1 text-sm leading-relaxed break-words whitespace-pre-wrap">
            {richText(payload.text, chat.mentionable)}
            {inlineMeta}
          </p>
        ) : (
          inlineMeta && <div>{inlineMeta}</div>
        )}
      </>
    )
  }

  return (
    <div
      data-msg={payload.id}
      className={cn(
        'group/msg relative -mx-1.5 flex gap-2.5 rounded-lg px-1.5 transition-colors duration-700',
        grouped ? 'mt-0.5' : 'mt-3 first:mt-1',
        highlighted
          ? 'bg-accent/20 duration-150'
          : mentionsMe
            ? 'bg-warning/10 hover:bg-warning/15 shadow-[inset_2px_0_0_var(--color-warning)]'
            : 'hover:bg-surface-2/50',
      )}
    >
      <div className="w-7 shrink-0 pt-0.5">
        {grouped ? (
          // Grouped messages show their time here, only while hovered.
          <time
            dateTime={new Date(payload.ts).toISOString()}
            title={fullFormat.format(payload.ts)}
            className="text-muted -ml-1 block pt-[5px] text-[10px] leading-none whitespace-nowrap opacity-0 group-focus-within/msg:opacity-100 group-hover/msg:opacity-100"
          >
            {timeFormat.format(payload.ts)}
          </time>
        ) : (
          <UserHoverCard userId={message.from}>
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => !own && openUserCard(message.from)}
              className={cn('block rounded-full', !own && 'cursor-pointer')}
            >
              {as ? (
                <NameAvatar seed={as.id} name={as.name} size="xs" src={portrait} />
              ) : (
                <NameAvatar seed={message.from} name={message.fromName} size="xs" />
              )}
            </button>
          </UserHoverCard>
        )}
      </div>
      <div className="min-w-0 flex-1 py-0.5">
        {!grouped && (
          <p className="truncate text-xs font-semibold">
            <UserHoverCard userId={message.from}>
              <button
                type="button"
                onClick={() => !own && openUserCard(message.from)}
                className={cn(!own && 'hover:underline')}
                style={{ color: chat.nameColor?.(message.from) ?? authorColor(message.from) }}
              >
                {author}
              </button>
            </UserHoverCard>
            {own && <span className="text-muted font-normal"> (você)</span>}
            {meta}
          </p>
        )}
        {!deleted && payload.replyTo && <Quote replyTo={payload.replyTo} />}
        {body}
        {previewUrl && <LinkPreviewCard url={previewUrl} />}
        {!deleted && <Reactions message={message} localIdentity={localIdentity} nameOf={nameOf} />}
      </div>

      {!deleted && (
        <div
          className={cn(
            'border-border bg-surface absolute -top-3 right-1 z-10 flex items-center rounded-lg border p-0.5 shadow-lg transition-opacity',
            toolbarVisible
              ? 'opacity-100'
              : 'pointer-events-none opacity-0 group-focus-within/msg:pointer-events-auto group-focus-within/msg:opacity-100 group-hover/msg:pointer-events-auto group-hover/msg:opacity-100',
          )}
        >
          <Popover open={reactOpen} onOpenChange={setReactOpen}>
            <ToolbarButton label="Reagir" as={PopoverTrigger}>
              <SmilePlus />
            </ToolbarButton>
            <PopoverContent side="top" align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
              <ReactionPicker
                onPick={(emoji) => {
                  setReactOpen(false)
                  chat.actions.react(message, emoji, localIdentity)
                }}
                current={message.reactions?.[localIdentity]}
              />
            </PopoverContent>
          </Popover>
          <ToolbarButton
            label="Responder"
            onClick={() => chat.store.getState().setReplyTo(replyQuote(message))}
          >
            <Reply />
          </ToolbarButton>
          <Menu open={menuOpen} onOpenChange={setMenuOpen}>
            <ToolbarButton label="Mais ações" as={MenuTrigger}>
              <MoreHorizontal />
            </ToolbarButton>
            <MenuContent
              align="end"
              className="min-w-44"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <MenuItem onSelect={() => chat.store.getState().setReplyTo(replyQuote(message))}>
                <Reply /> Responder
              </MenuItem>
              {textOf(message) && (
                <MenuItem
                  onSelect={() =>
                    void navigator.clipboard
                      .writeText(textOf(message)!)
                      .then(() => toast.success('Texto copiado'))
                  }
                >
                  <Copy /> Copiar texto
                </MenuItem>
              )}
              {payload.kind === 'file' && message.uploaded && (
                <MenuItem
                  onSelect={() => {
                    void saveAttachment(chat.id, payload.file)
                  }}
                >
                  <Download /> Salvar arquivo
                </MenuItem>
              )}
              {own && (payload.kind === 'text' || payload.kind === 'file') && (
                <MenuItem
                  onSelect={() =>
                    chat.store
                      .getState()
                      .setEditing({ id: payload.id, text: textOf(message) ?? '' })
                  }
                >
                  <Pencil /> Editar
                </MenuItem>
              )}
              {own && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    className="text-danger [&_svg]:text-danger"
                    onSelect={() => onDelete(message)}
                  >
                    <Trash2 /> Apagar
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </div>
      )}
    </div>
  )
})

function textOf(m: ChatMessage): string | null {
  if (m.payload.kind === 'text') return m.payload.text
  if (m.payload.kind === 'file') return m.payload.text ?? null
  return null
}

function MessageMeta({
  ts,
  edited,
  own,
  unsynced,
  withTime,
}: {
  ts: number
  edited: boolean
  own: boolean
  unsynced: boolean
  /**
   * The time and the sent check. Grouped messages leave them out (their time
   * shows on hover, at the left) and keep only "editada" and the sending clock.
   */
  withTime: boolean
}) {
  const status = own && (withTime || unsynced)
  if (!withTime && !edited && !status) return null
  return (
    <span
      className="text-muted ml-2 inline-flex translate-y-px items-center gap-1 align-baseline text-[11px] leading-none font-normal whitespace-nowrap not-italic"
      title={fullFormat.format(ts)}
    >
      {edited && <span>{withTime ? 'editada ·' : 'editada'}</span>}
      {withTime && <time dateTime={new Date(ts).toISOString()}>{timeFormat.format(ts)}</time>}
      {status &&
        (unsynced ? (
          <Clock3 className="size-3" aria-label="Enviando" />
        ) : (
          <Check className="size-3" aria-label="Enviada" />
        ))}
    </span>
  )
}

function GifMessage({ gif }: { gif: Gif }) {
  const width = Math.min(220, gif.width)
  return (
    <img
      src={gif.url}
      alt={gif.title || 'GIF'}
      title={gif.title}
      loading="lazy"
      decoding="async"
      draggable={false}
      width={width}
      height={Math.round((width * gif.height) / gif.width)}
      className="bg-surface-2 mt-1 max-w-full rounded-lg"
    />
  )
}

/** Thumbnail of the quoted message when it is an image we have. */
function useQuotedThumb(id: string): string | null {
  const original = useChatState((s) => s.messages.find((m) => m.payload.id === id))
  const file = original?.payload.kind === 'file' ? original.payload.file : null
  const state = useAttachments((s) => (file ? s.files[file.id] : undefined))
  if (!file || !isImageMime(file.mime)) return null
  return state?.status === 'ready' ? state.url : (file.thumb ?? null)
}

export function Quote({
  replyTo,
  compact,
}: {
  replyTo: ReplyTo
  /** In the composer (not clickable). */
  compact?: boolean
}) {
  const chat = useChatBackend()
  const thumb = useQuotedThumb(replyTo.id)
  const exists = useChatState((s) =>
    s.messages.some((m) => m.payload.id === replyTo.id && !m.deleted),
  )
  const color = chat.nameColor?.(replyTo.from) ?? authorColor(replyTo.from)
  const Icon = replyTo.kind === 'image' ? ImageIcon : replyTo.kind === 'file' ? Paperclip : null
  const content = (
    <>
      <span className="w-1 shrink-0 self-stretch rounded-full" style={{ background: color }} />
      <span className="min-w-0 flex-1 py-1">
        <span className="block truncate text-xs font-semibold" style={{ color }}>
          {replyTo.fromName}
        </span>
        <span className="text-muted flex items-center gap-1 text-xs">
          {Icon && <Icon className="size-3 shrink-0" />}
          <span className="line-clamp-2 break-words">{replyTo.snippet}</span>
        </span>
      </span>
      {thumb && <img src={thumb} alt="" className="size-10 shrink-0 rounded-md object-cover" />}
    </>
  )
  const cls =
    'bg-surface-3/70 flex w-full max-w-[320px] items-center gap-2 overflow-hidden rounded-lg pr-1 text-left'
  if (compact || !exists) return <div className={cn(cls, !compact && 'mt-1')}>{content}</div>
  return (
    <button
      type="button"
      className={cn(cls, 'hover:bg-surface-3 mt-1 transition-colors')}
      onClick={() => chat.store.getState().setHighlight(replyTo.id)}
      title="Ir para a mensagem"
    >
      {content}
    </button>
  )
}

function Reactions({
  message,
  localIdentity,
  nameOf,
}: {
  message: ChatMessage
  localIdentity: string
  nameOf: (identity: string) => string
}) {
  const chat = useChatBackend()
  const entries = Object.entries(message.reactions ?? {})
  if (!entries.length) return null
  const groups = new Map<string, string[]>()
  for (const [identity, emoji] of entries)
    groups.set(emoji, [...(groups.get(emoji) ?? []), identity])
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {[...groups].map(([emoji, people]) => {
        const mine = people.includes(localIdentity)
        const names = people.map((p) => (p === localIdentity ? 'Você' : nameOf(p)))
        return (
          <Tooltip key={emoji} content={`${names.join(', ')} reagiu com ${emoji}`}>
            <button
              type="button"
              onClick={() => chat.actions.react(message, emoji, localIdentity)}
              className={cn(
                'flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition-colors',
                mine
                  ? 'border-accent/60 bg-accent/20 text-fg'
                  : 'border-border bg-surface-2 text-muted hover:border-muted',
              )}
              aria-pressed={mine}
            >
              <span className="text-sm leading-none">{emoji}</span>
              {people.length}
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}

function ReactionPicker({
  onPick,
  current,
}: {
  onPick: (emoji: string) => void
  current?: string
}) {
  const [full, setFull] = useState(false)
  if (full) return <EmojiPicker onPick={onPick} />
  return (
    <div className="flex items-center gap-0.5 p-1.5">
      {QUICK_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onPick(emoji)}
          aria-label={`Reagir com ${emoji}`}
          className={cn(
            'hover:bg-surface-3 flex size-9 items-center justify-center rounded-full text-xl transition-transform hover:scale-110',
            current === emoji && 'bg-accent/25',
          )}
        >
          {emoji}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setFull(true)}
        aria-label="Mais emojis"
        className="text-muted hover:bg-surface-3 hover:text-fg flex size-9 items-center justify-center rounded-full"
      >
        <Plus className="size-5" />
      </button>
    </div>
  )
}

function ToolbarButton({
  label,
  children,
  onClick,
  as: Wrapper,
}: {
  label: string
  children: ReactNode
  onClick?: () => void
  as?: typeof PopoverTrigger | typeof MenuTrigger
}) {
  const button = (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="text-muted hover:bg-surface-3 hover:text-fg data-[state=open]:bg-surface-3 data-[state=open]:text-fg flex size-7 items-center justify-center rounded-md [&_svg]:size-4"
    >
      {children}
    </button>
  )
  const trigger = Wrapper ? <Wrapper asChild>{button}</Wrapper> : button
  return <Tooltip content={label}>{trigger}</Tooltip>
}
