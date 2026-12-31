import { useChatBackend } from './chat-context'
import { NameAvatar } from './media-tile'
import { typingSentence, type TypingSummary } from './typing-logic'

/**
 * Who is typing, floating over the bottom of the chat with no backdrop: their
 * small photos, a "+" when more are typing, and a speech bubble whose dots
 * rise in turn. The names are read out to screen readers only.
 */
export function TypingIndicator({ summary }: { summary: TypingSummary }) {
  const chat = useChatBackend()
  if (!summary.people.length) return null
  // At a mesa, those who play a character type as it.
  const people = summary.people.map(({ id, name }) => {
    const as = chat.characterOf?.(id)
    if (as) return { id, seed: as.id, name: as.name, photo: as.portraitUrl }
    const photo = chat.mentionPeople?.find((p) => p.id === id)?.avatarUrl ?? undefined
    return { id, seed: id, name, photo }
  })
  return (
    <div
      role="status"
      className="animate-fade-in pointer-events-none absolute bottom-2 left-3 z-10 flex items-center gap-1"
    >
      <span className="sr-only">{typingSentence({ ...summary, people })}</span>
      <span className="flex shrink-0 -space-x-1.5" aria-hidden="true">
        {people.map((p) => (
          <span key={p.id} className="ring-surface rounded-full ring-1">
            <NameAvatar seed={p.seed} name={p.name} size="2xs" src={p.photo} />
          </span>
        ))}
      </span>
      {summary.more && (
        <span className="text-muted text-[10px] font-semibold" aria-hidden="true">
          +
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
      className="typing-bubble h-3.5 w-[18px] shrink-0 overflow-visible"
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
