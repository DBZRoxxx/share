import { TYPING_TTL_MS } from '@share/shared/portal'
import { create } from 'zustand'
import { typingSummary, type Typer, type TypingSummary } from './typing-logic'

/**
 * Who is typing in each conversation (by its chat id: a channel, a Sussurro or
 * a call's room). Signals come from the realtime channel or, in a call, from
 * LiveKit; each lasts TYPING_TTL_MS unless renewed, and a message from the
 * person ends it at once.
 */
interface TypingState {
  byConv: Record<string, Record<string, Typer>>
}

export const useTyping = create<TypingState>()(() => ({ byConv: {} }))

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const timerKey = (conv: string, id: string) => `${conv}\n${id}`

function drop(conv: string, id: string) {
  const key = timerKey(conv, id)
  clearTimeout(timers.get(key))
  timers.delete(key)
  useTyping.setState((s) => {
    const people = s.byConv[conv]
    if (!people?.[id]) return s
    const { [id]: _gone, ...rest } = people
    const byConv = { ...s.byConv }
    if (Object.keys(rest).length) byConv[conv] = rest
    else delete byConv[conv]
    return { byConv }
  })
}

/** Someone said they are typing. */
export function setTyping(conv: string, id: string, name: string) {
  const now = Date.now()
  useTyping.setState((s) => {
    const people = s.byConv[conv] ?? {}
    const since = people[id]?.since ?? now
    return {
      byConv: {
        ...s.byConv,
        [conv]: { ...people, [id]: { id, name, since, until: now + TYPING_TTL_MS } },
      },
    }
  })
  const key = timerKey(conv, id)
  clearTimeout(timers.get(key))
  timers.set(
    key,
    setTimeout(() => drop(conv, id), TYPING_TTL_MS),
  )
}

/** They sent their message, or left. */
export function clearTyping(conv: string, id: string) {
  if (useTyping.getState().byConv[conv]?.[id]) drop(conv, id)
}

/** The conversation closed (e.g. the call ended). */
export function clearConversation(conv: string) {
  for (const id of Object.keys(useTyping.getState().byConv[conv] ?? {})) drop(conv, id)
}

const NOBODY: Record<string, Typer> = {}

/** Who to show as typing in a conversation (never the user). */
export function useTypers(conv: string, me: string): TypingSummary {
  const people = useTyping((s) => s.byConv[conv] ?? NOBODY)
  // Expired entries are dropped by their timers.
  return typingSummary(Object.values(people), me)
}
