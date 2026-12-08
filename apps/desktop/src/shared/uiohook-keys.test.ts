import { describe, expect, it } from 'vitest'
import { uiohookCodeFromVk } from './uiohook-keys'

// Expected values: uiohook-napi's UiohookKey (what Share's own hook reports).
describe('uiohookCodeFromVk', () => {
  it('matches uiohook for ordinary keys', () => {
    expect(uiohookCodeFromVk(0x41, false)).toBe(30) // A
    expect(uiohookCodeFromVk(0x31, false)).toBe(2) // 1
    expect(uiohookCodeFromVk(0x78, false)).toBe(67) // F9
    expect(uiohookCodeFromVk(0x87, false)).toBe(107) // F24
    expect(uiohookCodeFromVk(0x20, false)).toBe(57) // Space
    expect(uiohookCodeFromVk(0x1b, false)).toBe(1) // Escape
    expect(uiohookCodeFromVk(0x61, false)).toBe(79) // Numpad1
    expect(uiohookCodeFromVk(0x6f, true)).toBe(3637) // NumpadDivide
  })

  it('tells left and right modifiers apart', () => {
    expect(uiohookCodeFromVk(0xa2, false)).toBe(29) // Ctrl
    expect(uiohookCodeFromVk(0xa3, true)).toBe(3613) // CtrlRight
    expect(uiohookCodeFromVk(0xa5, true)).toBe(3640) // AltRight
    expect(uiohookCodeFromVk(0xa1, false)).toBe(54) // ShiftRight
    expect(uiohookCodeFromVk(0x5b, true)).toBe(3675) // Meta
  })

  it('maps the navigation block (extended) like uiohook', () => {
    expect(uiohookCodeFromVk(0x21, true)).toBe(3657) // PageUp
    expect(uiohookCodeFromVk(0x24, true)).toBe(3655) // Home
    expect(uiohookCodeFromVk(0x2d, true)).toBe(3666) // Insert
    expect(uiohookCodeFromVk(0x26, true)).toBe(57416) // ArrowUp
    expect(uiohookCodeFromVk(0x25, true)).toBe(57419) // ArrowLeft
  })

  it('marks the keypad navigation keys (NumLock off) and keypad Enter', () => {
    expect(uiohookCodeFromVk(0x26, false)).toBe(57416 | 0xee00)
    expect(uiohookCodeFromVk(0x0d, false)).toBe(28) // Enter
    expect(uiohookCodeFromVk(0x0d, true)).toBe(28 | 0x0e00) // NumpadEnter
  })

  it('has no code for keys uiohook ignores', () => {
    expect(uiohookCodeFromVk(0x07, false)).toBe(0)
    expect(uiohookCodeFromVk(300, false)).toBe(0)
  })
})
