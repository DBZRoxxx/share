import { describe, expect, it } from 'vitest'
import { createTickets } from './latest'

describe('createTickets', () => {
  it('drops an older answer that arrives after a newer one', () => {
    const ticket = createTickets()
    const first = ticket('a')
    const second = ticket('a')
    expect(second()).toBe(true)
    expect(first()).toBe(false)
  })

  it('applies an older answer while the newer one has not arrived (it may fail)', () => {
    const ticket = createTickets()
    const first = ticket('a')
    const second = ticket('a')
    expect(first()).toBe(true)
    expect(second()).toBe(true)
  })

  it('keeps each key apart', () => {
    const ticket = createTickets()
    const a = ticket('a')
    ticket('b')()
    expect(a()).toBe(true)
  })
})
