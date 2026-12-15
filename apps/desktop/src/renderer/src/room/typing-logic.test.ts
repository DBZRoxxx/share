import { describe, expect, it } from 'vitest'
import { typingNames, typingSentence, typingSummary, type Typer } from './typing-logic'

const t = (id: string, since: number, until = 100): Typer => ({ id, name: id, since, until })

describe('typingSummary', () => {
  it('names the first two to start, leaving out the user and expired signals', () => {
    const summary = typingSummary([t('Caio', 3), t('me', 0), t('Ana', 1), t('Bia', 2)], 'me', 50)
    expect(summary.people.map((p) => p.name)).toEqual(['Ana', 'Bia'])
    expect(summary.more).toBe(true)
    expect(typingSummary([t('Ana', 1, 40)], 'me', 50).people).toEqual([])
  })

  it('says nobody when nobody else types', () => {
    expect(typingSummary([t('me', 0)], 'me', 50)).toEqual({ people: [], more: false })
  })
})

describe('typingNames', () => {
  const names = (...ids: string[]) =>
    typingNames(
      typingSummary(
        ids.map((id, i) => t(id, i)),
        'me',
        0,
      ),
    )

  it('groups the first two and adds "e mais…" past them', () => {
    expect(names()).toBe('')
    expect(names('Ana')).toBe('Ana')
    expect(names('Ana', 'Bia')).toBe('Ana e Bia')
    expect(names('Ana', 'Bia', 'Caio')).toBe('Ana, Bia e mais…')
  })

  it('reads as a sentence for screen readers', () => {
    expect(typingSentence(typingSummary([t('Ana', 0)], 'me', 0))).toBe('Ana está digitando')
    expect(typingSentence(typingSummary([t('Ana', 0), t('Bia', 1)], 'me', 0))).toBe(
      'Ana e Bia estão digitando',
    )
  })
})
