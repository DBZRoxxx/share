import { describe, expect, it } from 'vitest'
import { findMentions, HERE, mentionsMe, splitMentions } from './mentions'

const members = ['Lia', 'Ezequiel Lara', 'Ezequiel', 'bruno.dm']

describe('splitMentions', () => {
  it('leaves text without @ alone', () => {
    expect(splitMentions('oi pessoal', members)).toEqual([{ kind: 'text', text: 'oi pessoal' }])
  })

  it('finds members, with spaces, longest name first, ignoring case', () => {
    expect(splitMentions('ei @ezequiel lara, bora?', members)).toEqual([
      { kind: 'text', text: 'ei ' },
      { kind: 'mention', text: '@ezequiel lara', name: 'Ezequiel Lara' },
      { kind: 'text', text: ', bora?' },
    ])
    expect(findMentions('@Ezequiel e @Lia', members).names).toEqual(new Set(['Ezequiel', 'Lia']))
  })

  it('finds @here', () => {
    expect(findMentions('@here sessão hoje', members)).toEqual({ here: true, names: new Set() })
  })

  it('needs a boundary on both sides', () => {
    expect(findMentions('mail@lia.com', members).names.size).toBe(0)
    expect(findMentions('@Liana chegou', members).names.size).toBe(0)
    expect(findMentions('@hereafter', members).here).toBe(false)
    expect(findMentions('(@Lia)', members).names).toEqual(new Set(['Lia']))
  })

  it('keeps unknown @words as text', () => {
    expect(splitMentions('@ninguém aqui', members)).toEqual([
      { kind: 'text', text: '@ninguém aqui' },
    ])
  })

  it('names HERE as the mention of @here', () => {
    expect(splitMentions('@HERE', [])).toEqual([{ kind: 'mention', text: '@HERE', name: HERE }])
  })
})

describe('mentionsMe', () => {
  it('is true for my nickname or @here', () => {
    expect(mentionsMe('oi @ezequiel lara', 'Ezequiel Lara')).toBe(true)
    expect(mentionsMe('@here', 'Lia')).toBe(true)
    expect(mentionsMe('oi @Ezequiel', 'Ezequiel Lara')).toBe(false)
    expect(mentionsMe('oi Lia', 'Lia')).toBe(false)
  })

  it('does not take a longer name that starts with mine for me', () => {
    expect(mentionsMe('oi @Ana Maria', 'Ana', ['Ana Maria', 'Lia'])).toBe(false)
    expect(mentionsMe('oi @ana e @Ana Maria', 'Ana', ['Ana Maria'])).toBe(true)
    expect(mentionsMe('@here pessoal', 'Ana', ['Ana Maria'])).toBe(true)
  })
})
