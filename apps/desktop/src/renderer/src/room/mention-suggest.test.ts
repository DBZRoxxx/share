import { describe, expect, it } from 'vitest'
import { completeMention, mentionQueryAt, rankMentions } from './mention-suggest'

const people = [
  { nickname: 'Lia' },
  { nickname: 'Ezequiel Lara' },
  { nickname: 'Bruno.dm' },
  { nickname: 'Juliana' },
]

describe('mentionQueryAt', () => {
  it('finds the mention being typed', () => {
    expect(mentionQueryAt('oi @li', 6)).toEqual({ start: 3, query: 'li' })
    expect(mentionQueryAt('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionQueryAt('@ezequiel la', 12)).toEqual({ start: 0, query: 'ezequiel la' })
  })

  it('ignores e-mails, a space right after @ and other lines', () => {
    expect(mentionQueryAt('mail@lia', 8)).toBeNull()
    expect(mentionQueryAt('@ oi', 4)).toBeNull()
    expect(mentionQueryAt('@lia\noi', 7)).toBeNull()
    expect(mentionQueryAt('sem arroba', 10)).toBeNull()
  })

  it('only looks before the caret', () => {
    expect(mentionQueryAt('@lia tudo bem', 2)).toEqual({ start: 0, query: 'l' })
  })
})

describe('rankMentions', () => {
  it('puts nicknames starting with the query first', () => {
    expect(rankMentions(people, 'li').map((p) => p.nickname)).toEqual(['Lia', 'Juliana'])
  })

  it('matches a word of the nickname, and queries with spaces', () => {
    expect(rankMentions(people, 'lara').map((p) => p.nickname)).toEqual(['Ezequiel Lara'])
    expect(rankMentions(people, 'ezequiel l').map((p) => p.nickname)).toEqual(['Ezequiel Lara'])
    expect(rankMentions(people, 'dm').map((p) => p.nickname)).toEqual(['Bruno.dm'])
  })

  it('lists everyone for an empty query, by name', () => {
    expect(rankMentions(people, '').map((p) => p.nickname)).toEqual([
      'Bruno.dm',
      'Ezequiel Lara',
      'Juliana',
      'Lia',
    ])
  })

  it('finds nothing once the name is done and a space follows', () => {
    expect(rankMentions(people, 'lia ')).toEqual([])
  })
})

describe('completeMention', () => {
  it('replaces what was typed and adds a space', () => {
    expect(completeMention('oi @li!', { start: 3, query: 'li' }, 'Lia')).toEqual({
      text: 'oi @Lia !',
      caret: 8,
    })
    expect(completeMention('@ez tudo', { start: 0, query: 'ez' }, 'Ezequiel Lara')).toEqual({
      text: '@Ezequiel Lara tudo',
      caret: 15,
    })
  })
})
