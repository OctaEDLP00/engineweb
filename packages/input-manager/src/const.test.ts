import { describe, expect, it } from 'vitest'
import { Button, KEYBOARD_MAP, buttonMask, keyLabel, type CodeKeys } from './const.js'

describe('KEYBOARD_MAP', () => {
  it('covers every code used by keyboard()', () => {
    const required: Array<CodeKeys> = [
      'Space',
      'Enter',
      'Escape',
      'KeyA',
      'KeyP',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]
    for (const code of required) expect(KEYBOARD_MAP[code]).toBeTypeOf('string')
  })

  it('maps every entry to a non-empty label', () => {
    for (const [code, label] of Object.entries(KEYBOARD_MAP)) {
      expect(label, code).toBeTypeOf('string')
      expect(label.length, code).toBeGreaterThan(0)
    }
  })
})

describe('keyLabel', () => {
  it('returns the mapped label', () => {
    expect(keyLabel('KeyA')).toBe('A')
    expect(keyLabel('ArrowLeft')).toBe('←')
    expect(keyLabel('Space')).toBe('Space')
    expect(keyLabel('Digit1')).toBe('1')
    expect(keyLabel('NumpadAdd')).toBe('Num+')
    expect(keyLabel('F5')).toBe('F5')
  })

  it('falls back to the raw code for unknown keys', () => {
    expect(keyLabel('Unidentified')).toBe('Unidentified')
    expect(keyLabel('')).toBe('')
  })
})

describe('buttonMask', () => {
  it('shifts by the abstract button index', () => {
    expect(buttonMask(Button.South)).toBe(1)
    expect(buttonMask(Button.DpadRight)).toBe(1 << 15)
  })
})
