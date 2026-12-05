import { describe, expect, it } from 'vitest'
import {
  NO_MODIFIERS,
  comboLabel,
  isModifierKey,
  isStandaloneAllowed,
  matchesHotkey,
  parseHotkey,
  sameHotkey,
} from './hotkey-logic'
import type { Hotkey } from './ipc'

const ctrlAlt1: Hotkey = {
  kind: 'key',
  code: 2,
  ctrl: true,
  alt: true,
  shift: false,
  meta: false,
  label: 'Ctrl+Alt+1',
}

describe('matchesHotkey', () => {
  it('matches the same key with exactly the same modifiers', () => {
    expect(matchesHotkey(ctrlAlt1, 'key', 2, { ...NO_MODIFIERS, ctrl: true, alt: true })).toBe(true)
  })

  it('does not fire with an extra or a missing modifier', () => {
    const mods = { ...NO_MODIFIERS, ctrl: true, alt: true, shift: true }
    expect(matchesHotkey(ctrlAlt1, 'key', 2, mods)).toBe(false)
    expect(matchesHotkey(ctrlAlt1, 'key', 2, { ...NO_MODIFIERS, ctrl: true })).toBe(false)
    expect(matchesHotkey(ctrlAlt1, 'key', 2, NO_MODIFIERS)).toBe(false)
  })

  it('tells keys and mouse buttons apart', () => {
    const mouse4: Hotkey = { ...ctrlAlt1, kind: 'mouse', code: 4, ctrl: false, alt: false }
    expect(matchesHotkey(mouse4, 'mouse', 4, NO_MODIFIERS)).toBe(true)
    expect(matchesHotkey(mouse4, 'key', 4, NO_MODIFIERS)).toBe(false)
  })

  it('compares two hotkeys regardless of their labels', () => {
    expect(sameHotkey(ctrlAlt1, { ...ctrlAlt1, label: 'other' })).toBe(true)
    expect(sameHotkey(ctrlAlt1, { ...ctrlAlt1, shift: true })).toBe(false)
  })
})

describe('keys allowed alone', () => {
  it('allows F keys, the numeric keypad and the navigation block', () => {
    for (const name of ['F1', 'F9', 'F12', 'F24', 'Numpad0', 'NumpadAdd', 'Insert', 'PageDown'])
      expect(isStandaloneAllowed(name), name).toBe(true)
  })

  it('refuses keys people type', () => {
    for (const name of ['A', '1', 'Space', 'Enter', 'ArrowUp', 'Tab', 'F25', 'Numpad', undefined])
      expect(isStandaloneAllowed(name), String(name)).toBe(false)
  })

  it('knows the modifiers', () => {
    expect(isModifierKey('CtrlRight')).toBe(true)
    expect(isModifierKey('Meta')).toBe(true)
    expect(isModifierKey('A')).toBe(false)
    expect(isModifierKey(undefined)).toBe(false)
  })
})

describe('comboLabel', () => {
  it('lists the modifiers in a fixed order', () => {
    const mods = { ctrl: true, alt: true, shift: true, meta: true }
    expect(comboLabel(mods, '1')).toBe('Ctrl+Alt+Shift+Win+1')
    expect(comboLabel(NO_MODIFIERS, 'F9')).toBe('F9')
  })
})

describe('parseHotkey', () => {
  it('keeps a valid hotkey', () => {
    expect(parseHotkey(ctrlAlt1)).toEqual(ctrlAlt1)
  })

  it('rejects what is not a hotkey', () => {
    expect(parseHotkey(null)).toBeNull()
    expect(parseHotkey({ kind: 'key', code: -1 })).toBeNull()
    expect(parseHotkey({ kind: 'key', code: 1.5 })).toBeNull()
    expect(parseHotkey({ kind: 'mouse', code: 1 })).toBeNull()
    expect(parseHotkey({ kind: 'wheel', code: 1 })).toBeNull()
  })

  it('treats missing modifiers as not held', () => {
    expect(parseHotkey({ kind: 'key', code: 67, label: 'F9' })).toEqual({
      kind: 'key',
      code: 67,
      ...NO_MODIFIERS,
      label: 'F9',
    })
  })
})
