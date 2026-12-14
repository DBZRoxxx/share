import { useChatBackend } from './chat-context'
import { NameAvatar } from './media-tile'
import { typingNames, typingSentence, type TypingSummary } from './typing-logic'

/**
 * Who is typing, floating over the bottom of the chat: their photos, their
 * names in group chats ("Ana, Bruno e mais…"), and a speech bubble whose dots
 * rise in turn. In a Sussurro the photo says who it is.
 */
export function TypingIndicator({ summary }: { summary: TypingSummary }) {
  const chat = useChatBackend()
  if (!summary.people.length) return null
  const photoOf = (id: string) =>
    chat.mentionPeople?.find((p) => p.id === id)?.avatarUrl ?? undefined
  return (
    <div
      role="status"
      className="border-border bg-surface-2/95 animate-fade-in pointer-events-none absolute bottom-2 left-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full border py-1 pr-2.5 pl-1 shadow-lg backdrop-blur"
    >
      <span className="sr-only">{typingSentence(summary)}</span>
      <span className="flex shrink-0 -space-x-2" aria-hidden="true">
        {summary.people.map((p) => (
          <span key={p.id} className="ring-surface-2 rounded-full ring-2">
            <NameAvatar seed={p.id} name={p.name} size="xs" src={photoOf(p.id)} />
          </span>
        ))}
      </span>
      {!chat.oneOnOne && (
        <span className="text-muted min-w-0 truncate text-xs font-medium" aria-hidden="true">
          {typingNames(summary)}
        </span>
      )}
      <SpeechBubble />
    </div>
  )
}

/** A parchment speech bubble with a gold rim and three dots that rise in turn. */
function SpeechBubble() {
  return (
    <svg
      viewBox="0 0 30 24"
      className="typing-bubble h-5 w-[25px] shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <path
        d="M6 1.5h18a4.5 4.5 0 0 1 4.5 4.5v8a4.5 4.5 0 0 1-4.5 4.5H11l-5.5 4v-4H6A4.5 4.5 0 0 1 1.5 14V6A4.5 4.5 0 0 1 6 1.5z"
        className="fill-parchment stroke-accent"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle className="typing-dot fill-ink" cx="9.5" cy="10" r="1.9" />
      <circle className="typing-dot fill-ink" cx="15" cy="10" r="1.9" />
      <circle className="typing-dot fill-ink" cx="20.5" cy="10" r="1.9" />
    </svg>
  )
}
