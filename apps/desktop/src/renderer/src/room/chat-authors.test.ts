import type { ChatMessage, ChatSpeaker } from '@share/shared/chat'
import { describe, expect, it } from 'vitest'
import { chatPortraits, isGrouped } from './chat-authors'

const lyra = (portraitUrl: string | null = null): ChatSpeaker => ({
  id: 'lyra',
  name: 'Lyra',
  portraitUrl,
})
const msg = (as?: ChatSpeaker, from = 'ana', ts = 60_000): ChatMessage => ({
  payload: { v: 1, id: `${from}-${ts}`, ts, kind: 'text', text: 'oi' },
  from,
  fromName: from,
  ...(as && { as }),
})

describe('isGrouped', () => {
  it('groups a person in the same minute', () => {
    expect(isGrouped(msg(), msg())).toBe(true)
    expect(isGrouped(msg(lyra()), msg(lyra('new')))).toBe(true)
    expect(isGrouped(undefined, msg())).toBe(false)
    expect(isGrouped(msg(), msg(undefined, 'ana', 120_000))).toBe(false)
    expect(isGrouped(msg(), msg(undefined, 'bia'))).toBe(false)
  })
  it('separates the characters of one person', () => {
    expect(isGrouped(msg(lyra()), msg())).toBe(false)
    expect(isGrouped(msg(lyra()), msg({ ...lyra(), id: 'orc' }))).toBe(false)
  })
})

describe('chatPortraits', () => {
  it('uses the last portrait of each character', () => {
    expect(chatPortraits([msg(lyra('old')), msg(lyra('new')), msg(lyra())]).get('lyra')).toBe('new')
  })
  it('prefers the one known today', () => {
    const known = new Map([['lyra', 'today']])
    expect(chatPortraits([msg(lyra('old'))], known).get('lyra')).toBe('today')
  })
})
