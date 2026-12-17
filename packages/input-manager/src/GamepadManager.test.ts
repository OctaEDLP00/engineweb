import { describe, expect, it, vi } from 'vitest'
import { Button } from './const.js'
import { GamepadManager } from './GamepadManager.js'
import type { PadState } from './PadState.js'
import { buttonLabel } from './utils/buttonLabel.js'
import { deadzoneScale } from './utils/deadzoneScale.js'
import { detectFamily } from './utils/detectFamily.js'

interface FakeButton {
  pressed: boolean
  touched: boolean
  value: number
}

interface FakeActuator {
  playEffect: (type: string, params: Record<string, number>) => Promise<string>
  reset?: () => Promise<string>
}

interface FakeGamepad {
  index: number
  id: string
  connected: boolean
  mapping: string
  timestamp: number
  axes: Array<number>
  buttons: Array<FakeButton>
  vibrationActuator?: FakeActuator
}

function makeButtons(count = 17): Array<FakeButton> {
  return Array.from({ length: count }, () => ({ pressed: false, touched: false, value: 0 }))
}

function makeGamepad(
  index: number,
  options: {
    id?: string
    mapping?: string
    axes?: Array<number>
    buttons?: Array<FakeButton>
    connected?: boolean
  } = {},
): FakeGamepad {
  return {
    index,
    id: options.id ?? 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)',
    connected: options.connected ?? true,
    mapping: options.mapping ?? 'standard',
    timestamp: 0,
    axes: options.axes ?? [0, 0, 0, 0],
    buttons: options.buttons ?? makeButtons(),
  }
}

function source(pads: Array<FakeGamepad | null>): () => ArrayLike<Gamepad | null> {
  return () => pads as unknown as ArrayLike<Gamepad | null>
}

function requirePad(state: PadState | null): PadState {
  if (!state) throw new Error('expected a connected pad')
  return state
}

describe('detectFamily', () => {
  it('recognises the three console families by name and vendor id', () => {
    expect(detectFamily('Xbox Wireless Controller (Vendor: 045e)')).toBe('xbox')
    expect(detectFamily('XInput STANDARD GAMEPAD')).toBe('xbox')
    expect(detectFamily('DualSense Wireless Controller (Vendor: 054c)')).toBe('playstation')
    expect(detectFamily('PLAYSTATION(R)3 Controller')).toBe('playstation')
    expect(detectFamily('Nintendo Switch Pro Controller')).toBe('nintendo')
    expect(detectFamily('Joy-Con (L)')).toBe('nintendo')
    expect(detectFamily('USB Gamepad')).toBe('generic')
    expect(detectFamily('')).toBe('generic')
  })
})

describe('deadzoneScale', () => {
  it('collapses input inside the deadzone', () => {
    expect(deadzoneScale(0, 0, 0.15)).toBe(0)
    expect(deadzoneScale(0.1, 0.05, 0.15)).toBe(0)
  })

  it('rescales the usable range to reach one', () => {
    expect(0.6 * deadzoneScale(0.6, 0, 0.2)).toBeCloseTo(0.5)
    expect(1 * deadzoneScale(1, 0, 0.2)).toBeCloseTo(1)
  })

  it('keeps diagonals radial and clamps out-of-range magnitudes', () => {
    const scale = deadzoneScale(1, 1, 0)
    expect(1 * scale).toBeCloseTo(Math.SQRT1_2)
    expect(1 * scale).toBeCloseTo(Math.SQRT1_2)
  })

  it('treats invalid deadzones and axes defensively', () => {
    expect(deadzoneScale(0.5, 0, 1)).toBe(0)
    expect(deadzoneScale(0.5, 0, -1)).toBeGreaterThan(0)
    expect(deadzoneScale(Number.NaN, 0, 0.2)).toBe(0)
    expect(deadzoneScale(Number.POSITIVE_INFINITY, 0, 0.2)).toBe(0)
  })
})

describe('buttonLabel', () => {
  it('renders the family-specific glyph for face buttons', () => {
    expect(buttonLabel(Button.South, 'xbox')).toBe('A')
    expect(buttonLabel(Button.South, 'playstation')).toBe('Cross')
    expect(buttonLabel(Button.South, 'nintendo')).toBe('B')
    expect(buttonLabel(Button.South, 'generic')).toBe('South')
  })

  it('maps shoulders, menu buttons and sticks', () => {
    expect(buttonLabel(Button.LeftBumper, 'playstation')).toBe('L1')
    expect(buttonLabel(Button.RightTrigger, 'xbox')).toBe('RT')
    expect(buttonLabel(Button.Start, 'playstation')).toBe('Options')
    expect(buttonLabel(Button.Select, 'nintendo')).toBe('Minus')
    expect(buttonLabel(Button.LeftStick, 'xbox')).toBe('LS')
  })
})

describe('GamepadManager construction', () => {
  it('rejects out-of-range numeric options', () => {
    expect(() => new GamepadManager({ maxPads: 0 })).toThrow(RangeError)
    expect(() => new GamepadManager({ maxPads: 1.5 })).toThrow(RangeError)
    expect(() => new GamepadManager({ deadzone: -0.1 })).toThrow(RangeError)
    expect(() => new GamepadManager({ deadzone: 1 })).toThrow(RangeError)
    expect(() => new GamepadManager({ triggerDeadzone: 2 })).toThrow(RangeError)
    expect(() => new GamepadManager({ buttonThreshold: 0 })).toThrow(RangeError)
    expect(() => new GamepadManager({ buttonThreshold: 1.5 })).toThrow(RangeError)
  })

  it('rejects non-function callbacks and sources', () => {
    expect(() => new GamepadManager({ getGamepads: 'x' as never })).toThrow(TypeError)
    expect(() => new GamepadManager({ onConnect: 'x' as never })).toThrow(TypeError)
    expect(() => new GamepadManager({ onDisconnect: 'x' as never })).toThrow(TypeError)
  })

  it('starts empty and survives an environment without the Gamepad API', () => {
    const manager = new GamepadManager()
    expect(manager.count).toBe(0)
    expect(() => manager.poll()).not.toThrow()
    expect(manager.count).toBe(0)
  })
})

describe('GamepadManager polling', () => {
  it('discovers pads and exposes buttons, axes and metadata', () => {
    const pad = makeGamepad(0, { axes: [0.1, 0.05, 0.8, 0] })
    pad.buttons[Button.South].pressed = true
    const manager = new GamepadManager({ getGamepads: source([pad]) })

    manager.poll(100)

    const state = requirePad(manager.get(0))
    expect(manager.count).toBe(1)
    expect(state.connected).toBe(true)
    expect(state.index).toBe(0)
    expect(state.family).toBe('xbox')
    expect(state.mapping).toBe('standard')
    expect(state.timestamp).toBe(100)
    expect(state.isPressed(Button.South)).toBe(true)
    expect(state.isJustPressed(Button.South)).toBe(true)
    expect(state.buttonValue(Button.South)).toBe(1)
    expect(state.leftX).toBe(0)
    expect(state.leftY).toBe(0)
    expect(state.rightX).toBeCloseTo((0.8 - 0.15) / 0.85)
    expect(state.rightY).toBe(0)
  })

  it('computes rising and falling edges across polls', () => {
    const pad = makeGamepad(0)
    const manager = new GamepadManager({ getGamepads: source([pad]) })
    manager.poll(0)
    const state = requirePad(manager.get(0))
    expect(state.isPressed(Button.South)).toBe(false)

    pad.buttons[Button.South].pressed = true
    manager.poll(16)
    expect(state.isJustPressed(Button.South)).toBe(true)
    expect(state.isJustReleased(Button.South)).toBe(false)

    manager.poll(32)
    expect(state.isJustPressed(Button.South)).toBe(false)
    expect(state.isPressed(Button.South)).toBe(true)

    pad.buttons[Button.South].pressed = false
    manager.poll(48)
    expect(state.isJustReleased(Button.South)).toBe(true)
    expect(state.isPressed(Button.South)).toBe(false)
  })

  it('applies the trigger deadzone and derives the D-pad vector', () => {
    const pad = makeGamepad(0)
    pad.buttons[Button.LeftTrigger].value = 0.5
    pad.buttons[Button.RightTrigger].value = 0.05
    pad.buttons[Button.DpadUp].pressed = true
    pad.buttons[Button.DpadRight].pressed = true
    const manager = new GamepadManager({ getGamepads: source([pad]) })

    manager.poll()
    const state = requirePad(manager.get(0))
    expect(state.leftTrigger).toBeCloseTo((0.5 - 0.1) / 0.9)
    expect(state.rightTrigger).toBe(0)
    expect(state.dpadX).toBe(1)
    expect(state.dpadY).toBe(-1)
  })

  it('ignores non-finite button values and axes', () => {
    const pad = makeGamepad(0, { axes: [Number.NaN, Number.POSITIVE_INFINITY, 0, 0] })
    pad.buttons[Button.South].value = Number.NaN
    const manager = new GamepadManager({ getGamepads: source([pad]) })
    manager.poll()
    const state = requirePad(manager.get(0))
    expect(state.leftX).toBe(0)
    expect(state.leftY).toBe(0)
    expect(state.isPressed(Button.South)).toBe(false)
    expect(state.buttonValue(Button.South)).toBe(0)
  })

  it('marks non-standard mappings as raw', () => {
    const pad = makeGamepad(0, { mapping: 'xr-standard', id: 'Oculus Touch' })
    const manager = new GamepadManager({ getGamepads: source([pad]) })
    manager.poll()
    expect(manager.get(0)?.mapping).toBe('raw')
    expect(manager.get(0)?.family).toBe('generic')
  })

  it('drops pads that disappear and re-adopts them later', () => {
    const pads: Array<FakeGamepad | null> = [makeGamepad(0)]
    const manager = new GamepadManager({ getGamepads: source(pads) })
    manager.poll()
    const state = requirePad(manager.get(0))
    expect(manager.count).toBe(1)

    pads[0] = null
    manager.poll()
    expect(manager.count).toBe(0)
    expect(manager.get(0)).toBeNull()
    expect(state.connected).toBe(false)
    expect(state.isPressed(Button.South)).toBe(false)

    pads[0] = makeGamepad(0)
    manager.poll()
    expect(manager.count).toBe(1)
    expect(manager.get(0)).toBe(state)
  })

  it('respects maxPads and slot iteration', () => {
    const pads: Array<FakeGamepad | null> = [makeGamepad(0), makeGamepad(1)]
    const manager = new GamepadManager({ maxPads: 1, getGamepads: source(pads) })
    manager.poll()
    expect(manager.count).toBe(1)
    expect(manager.get(0)).not.toBeNull()
    expect(manager.get(1)).toBeNull()
    expect(manager.getSlot(0)).not.toBeNull()
    expect(manager.getSlot(1)).toBeNull()

    const visited: Array<number> = []
    manager.forEach((pad, slot) => visited.push(pad.index * 10 + slot))
    expect(visited).toEqual([0])
  })

  it('emits connect and disconnect callbacks exactly once', () => {
    const pads: Array<FakeGamepad | null> = []
    const events: Array<string> = []
    const manager = new GamepadManager({
      getGamepads: source(pads),
      onConnect: pad => events.push(`connect:${pad.index}`),
      onDisconnect: pad => events.push(`disconnect:${pad.index}`),
    })

    pads.push(makeGamepad(0))
    manager.poll()
    manager.poll()
    pads.length = 0
    manager.poll()

    expect(events).toEqual(['connect:0', 'disconnect:0'])
  })

  it('adopts pads from connection events and detaches cleanly', () => {
    const target = new EventTarget()
    const manager = new GamepadManager()
    const pad = makeGamepad(0)
    manager.attach(target)

    target.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
    expect(manager.count).toBe(1)
    expect(manager.get(0)?.connected).toBe(true)

    target.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: pad }))
    expect(manager.count).toBe(0)

    manager.detach()
    target.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
    expect(manager.count).toBe(0)
  })
})

describe('GamepadManager haptics', () => {
  it('plays and stops dual-rumble effects', async () => {
    const playEffect = vi.fn().mockResolvedValue('complete')
    const reset = vi.fn().mockResolvedValue('complete')
    const pad = makeGamepad(0)
    pad.vibrationActuator = { playEffect, reset }
    const manager = new GamepadManager({ getGamepads: source([pad]) })
    manager.poll()

    await expect(
      manager.rumble(0, { duration: 120, strongMagnitude: 0.4, weakMagnitude: 2 }),
    ).resolves.toBe(true)
    expect(playEffect).toHaveBeenCalledWith('dual-rumble', {
      duration: 120,
      startDelay: 0,
      strongMagnitude: 0.4,
      weakMagnitude: 1,
    })
    await expect(manager.stopRumble(0)).resolves.toBe(true)
    expect(reset).toHaveBeenCalledOnce()
  })

  it('returns false when the pad or actuator is missing', async () => {
    const manager = new GamepadManager({ getGamepads: source([makeGamepad(0)]) })
    manager.poll()
    await expect(manager.rumble(0, { duration: 50 })).resolves.toBe(false)
    await expect(manager.stopRumble(0)).resolves.toBe(false)
    await expect(manager.rumble(9, { duration: 50 })).resolves.toBe(false)
  })

  it('rejects invalid durations', async () => {
    const manager = new GamepadManager()
    await expect(manager.rumble(0, { duration: 0 })).rejects.toThrow(RangeError)
  })
})
