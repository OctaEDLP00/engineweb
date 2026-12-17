import { describe, expect, it } from 'vitest'
import { Button } from './const.js'
import { InputContext } from './InputContext.js'
import { InputManager } from './InputManager.js'
import { InputMap } from './InputMap.js'
import { gamepadAxis, gamepadButton, keyboard, pointerAxis, pointerButton } from './bindings.js'

interface FakeButton {
  pressed: boolean
  touched: boolean
  value: number
}

interface FakeGamepad {
  index: number
  id: string
  connected: boolean
  mapping: string
  timestamp: number
  axes: Array<number>
  buttons: Array<FakeButton>
}

function makeButtons(count = 17): Array<FakeButton> {
  return Array.from({ length: count }, () => ({ pressed: false, touched: false, value: 0 }))
}

function makeGamepad(index: number, axes: Array<number> = [0, 0, 0, 0]): FakeGamepad {
  return {
    index,
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)',
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes,
    buttons: makeButtons(),
  }
}

function source(pads: Array<FakeGamepad | null>): () => ArrayLike<Gamepad | null> {
  return () => pads as unknown as ArrayLike<Gamepad | null>
}

function keyEvent(type: 'keydown' | 'keyup', code: string): Event {
  return Object.assign(new Event(type, { cancelable: true }), { code })
}

function pointerEvent(
  type: string,
  init: { button?: number; clientX?: number; clientY?: number; deltaY?: number } = {},
): Event {
  return Object.assign(new Event(type, { cancelable: true }), {
    button: init.button ?? 0,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    deltaY: init.deltaY ?? 0,
  })
}

class FakeTarget extends EventTarget {
  rect = { left: 0, top: 0, width: 200, height: 100 }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect
  }
}

describe('InputMap', () => {
  it('accepts variadic bindings and arrays, and copies them', () => {
    const bindings = [keyboard('KeyA'), keyboard('KeyD')]
    const map = new InputMap('test')
    map.bind('move', bindings)
    map.bind('jump', keyboard('Space'), gamepadButton(Button.South))

    bindings.length = 0
    expect(map.get('move')).toHaveLength(2)
    expect(map.get('jump')).toHaveLength(2)
    expect(map.size).toBe(2)
    expect(map.has('move')).toBe(true)
    expect(map.has('missing')).toBe(false)
  })

  it('rebinds, unbinds and clears actions', () => {
    const map = new InputMap()
    map.bind('jump', keyboard('Space'))
    map.rebind('jump', keyboard('KeyJ'))
    expect(map.get('jump')?.[0]).toMatchObject({ code: 'KeyJ' })
    expect(map.unbind('jump')).toBe(true)
    expect(map.unbind('jump')).toBe(false)
    expect(map.get('jump')).toBeNull()

    map.bind('a', keyboard('KeyA'))
    map.clear()
    expect(map.size).toBe(0)
  })

  it('rejects empty actions, empty binding lists and invalid bindings', () => {
    const map = new InputMap()
    expect(() => map.bind('', keyboard('Space'))).toThrow(TypeError)
    expect(() => map.bind('jump')).toThrow(RangeError)
    expect(() => map.bind('jump', [])).toThrow(RangeError)
    expect(() => map.bind('jump', { device: 'nope' } as never)).toThrow(TypeError)
  })

  it('reports whether a keyboard code is used', () => {
    const map = new InputMap()
    map.bind('jump', keyboard('Space'), gamepadButton(Button.South))
    expect(map.hasCode('Space')).toBe(true)
    expect(map.hasCode('Enter')).toBe(false)
  })
})

describe('InputContext', () => {
  it('stores bindings in its own map', () => {
    const context = new InputContext('menu')
    context.bind('accept', keyboard('Enter'))
    expect(context.has('accept')).toBe(true)
    expect(context.map.get('accept')).toHaveLength(1)
    expect(context.unbind('accept')).toBe(true)
    expect(context.has('accept')).toBe(false)
  })

  it('rejects empty names', () => {
    expect(() => new InputContext('')).toThrow(TypeError)
  })
})

describe('binding helpers', () => {
  it('creates bindings with defaults and options', () => {
    expect(keyboard('Space')).toMatchObject({ device: 'keyboard', code: 'Space', scale: 1 })
    expect(keyboard('KeyA', { scale: -1 })).toMatchObject({ scale: -1 })
    expect(pointerButton(2)).toMatchObject({ device: 'pointer', button: 2, scale: 1 })
    expect(pointerAxis('x', { scale: -1 })).toMatchObject({ axis: 'x', scale: -1 })
    expect(gamepadButton(Button.South, { pad: 1 })).toMatchObject({ pad: 1, scale: 1 })
    expect(gamepadAxis('leftX', { deadzone: 0.2, scale: -1 })).toMatchObject({
      axis: 'leftX',
      pad: null,
      scale: -1,
      deadzone: 0.2,
    })
  })

  it('validates arguments', () => {
    expect(() => keyboard('' as never)).toThrow(TypeError)
    expect(() => pointerButton(-1)).toThrow(RangeError)
    expect(() => pointerButton(1.5)).toThrow(RangeError)
    expect(() => pointerAxis('z' as never)).toThrow(RangeError)
    expect(() => gamepadButton(Button.South, { pad: -1 })).toThrow(RangeError)
    expect(() => gamepadAxis('leftX', { deadzone: 1 })).toThrow(RangeError)
    expect(() => gamepadAxis('nope' as never)).toThrow(RangeError)
  })
})

describe('InputManager keyboard', () => {
  it('maps keys to actions and computes edges', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))

    target.dispatchEvent(keyEvent('keydown', 'Space'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(true)
    expect(input.isJustPressed('jump')).toBe(true)
    expect(input.isJustReleased('jump')).toBe(false)

    input.update(16)
    expect(input.isJustPressed('jump')).toBe(false)
    expect(input.isPressed('jump')).toBe(true)

    target.dispatchEvent(keyEvent('keyup', 'Space'))
    input.update(32)
    expect(input.isPressed('jump')).toBe(false)
    expect(input.isJustReleased('jump')).toBe(true)
    expect(input.isJustPressed('jump')).toBe(false)
  })

  it('builds an axis from negative and positive keys', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('move-x', keyboard('KeyA', { scale: -1 }), keyboard('KeyD'))

    target.dispatchEvent(keyEvent('keydown', 'KeyD'))
    input.update(0)
    expect(input.getAxis('move-x')).toBe(1)

    target.dispatchEvent(keyEvent('keydown', 'KeyA'))
    input.update(16)
    expect(input.getAxis('move-x')).toBe(0)

    target.dispatchEvent(keyEvent('keyup', 'KeyD'))
    input.update(32)
    expect(input.getAxis('move-x')).toBe(-1)
  })

  it('ignores unmapped keys and repeated keydown events', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))

    target.dispatchEvent(keyEvent('keydown', 'KeyX'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(false)

    target.dispatchEvent(keyEvent('keydown', 'Space'))
    target.dispatchEvent(keyEvent('keydown', 'Space'))
    input.update(16)
    expect(input.isJustPressed('jump')).toBe(true)
    input.update(32)
    expect(input.isJustPressed('jump')).toBe(false)
  })

  it('clears held keys on blur', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))
    target.dispatchEvent(keyEvent('keydown', 'Space'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(true)

    target.dispatchEvent(new Event('blur'))
    expect(input.isPressed('jump')).toBe(false)
  })

  it('only prevents default for bound keys when enabled', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target, preventDefault: true })
    input.bind('jump', keyboard('Space'))

    const bound = keyEvent('keydown', 'Space')
    target.dispatchEvent(bound)
    expect(bound.defaultPrevented).toBe(true)

    const unbound = keyEvent('keydown', 'KeyX')
    target.dispatchEvent(unbound)
    expect(unbound.defaultPrevented).toBe(false)
  })

  it('supports rebinding and unbinding', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))
    input.bind('jump', keyboard('KeyJ'))

    target.dispatchEvent(keyEvent('keydown', 'Space'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(false)

    target.dispatchEvent(keyEvent('keydown', 'KeyJ'))
    input.update(16)
    expect(input.isPressed('jump')).toBe(true)

    input.unbind('jump')
    expect(input.isPressed('jump')).toBe(false)
    input.clearBindings()
    expect(input.baseMap.size).toBe(0)
  })
})

describe('InputManager pointer', () => {
  it('maps pointer buttons and normalizes axes', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('fire', pointerButton(0))
    input.bind('aim-x', pointerAxis('x'))

    target.dispatchEvent(pointerEvent('pointerdown', { button: 0, clientX: 100, clientY: 50 }))
    input.update(0)
    expect(input.isPressed('fire')).toBe(true)
    expect(input.isJustPressed('fire')).toBe(true)
    expect(input.getAxis('aim-x')).toBeCloseTo(0)

    target.dispatchEvent(pointerEvent('pointermove', { clientX: 200, clientY: 50 }))
    input.update(16)
    expect(input.getAxis('aim-x')).toBeCloseTo(1)
    expect(input.pointer.deltaX).toBe(100)

    target.dispatchEvent(pointerEvent('pointerup', { button: 0, clientX: 200, clientY: 50 }))
    input.update(32)
    expect(input.isPressed('fire')).toBe(false)
    expect(input.isJustReleased('fire')).toBe(true)
  })

  it('accumulates wheel deltas per frame', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    target.dispatchEvent(pointerEvent('wheel', { deltaY: 10 }))
    target.dispatchEvent(pointerEvent('wheel', { deltaY: 5 }))
    input.update(0)
    expect(input.pointer.wheel).toBe(15)
    input.update(16)
    expect(input.pointer.wheel).toBe(0)
  })
})

describe('InputManager gamepads', () => {
  it('maps buttons and axes, including edges', () => {
    const pad = makeGamepad(0)
    const input = new InputManager({
      target: null,
      autoAttach: false,
      gamepads: { getGamepads: source([pad]) },
    })
    input.bind('jump', gamepadButton(Button.South))
    input.bind('move-x', gamepadAxis('leftX'))

    pad.buttons[Button.South].pressed = true
    pad.axes[0] = 1
    input.update(0)
    expect(input.isPressed('jump')).toBe(true)
    expect(input.isJustPressed('jump')).toBe(true)
    expect(input.getAxis('move-x')).toBeCloseTo(1)
    expect(input.isJustPressed('move-x')).toBe(true)

    input.update(16)
    expect(input.isJustPressed('jump')).toBe(false)
    expect(input.isJustPressed('move-x')).toBe(false)

    pad.buttons[Button.South].pressed = false
    pad.axes[0] = 0
    input.update(32)
    expect(input.isJustReleased('jump')).toBe(true)
    expect(input.isJustReleased('move-x')).toBe(true)
  })

  it('routes bindings to a specific native pad index', () => {
    const pads = [makeGamepad(0), makeGamepad(1)]
    const input = new InputManager({
      target: null,
      autoAttach: false,
      gamepads: { getGamepads: source(pads) },
    })
    input.bind('jump-p2', gamepadButton(Button.South, { pad: 1 }))

    pads[0].buttons[Button.South].pressed = true
    input.update(0)
    expect(input.isPressed('jump-p2')).toBe(false)

    pads[1].buttons[Button.South].pressed = true
    input.update(16)
    expect(input.isPressed('jump-p2')).toBe(true)
  })

  it('applies per-binding deadzones and scales', () => {
    const pad = makeGamepad(0)
    const input = new InputManager({
      target: null,
      autoAttach: false,
      gamepads: { getGamepads: source([pad]) },
    })
    input.bind('move-x', gamepadAxis('leftX', { scale: -1, deadzone: 0.5 }))

    pad.axes[0] = 0.3
    input.update(0)
    expect(input.getAxis('move-x')).toBe(0)

    pad.axes[0] = 1
    input.update(16)
    expect(input.getAxis('move-x')).toBeCloseTo(-1)
  })
})

describe('InputManager contexts', () => {
  it('lets the topmost context override actions and fall back otherwise', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))
    input.bind('pause', keyboard('Escape'))

    const menu = new InputContext('menu')
    menu.bind('jump', keyboard('Enter'))
    input.pushContext(menu)
    expect(input.context).toBe(menu)
    expect(input.contextCount).toBe(1)

    target.dispatchEvent(keyEvent('keydown', 'Space'))
    target.dispatchEvent(keyEvent('keydown', 'Escape'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(false)
    expect(input.isPressed('pause')).toBe(true)

    target.dispatchEvent(keyEvent('keydown', 'Enter'))
    input.update(16)
    expect(input.isPressed('jump')).toBe(true)

    expect(input.popContext()).toBe(menu)
    expect(input.popContext()).toBeNull()
    input.setContext(menu)
    expect(input.context).toBe(menu)
    input.setContext(null)
    expect(input.context).toBeNull()
  })

  it('validates context operations', () => {
    const input = new InputManager({ target: null, autoAttach: false })
    expect(() => input.pushContext({} as never)).toThrow(TypeError)
    expect(() => input.setContext({} as never)).toThrow(TypeError)
  })
})

describe('InputManager vectors and lifecycle', () => {
  it('reuses the vector object', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('x', keyboard('KeyD'))
    input.bind('y', keyboard('KeyS'))

    const vector = input.getVector('x', 'y')
    expect(vector).toBe(input.vector)

    target.dispatchEvent(keyEvent('keydown', 'KeyD'))
    target.dispatchEvent(keyEvent('keydown', 'KeyS'))
    input.update(0)
    expect(input.getVector('x', 'y')).toBe(vector)
    expect(vector).toEqual({ x: 1, y: 1 })

    const out = { x: 0, y: 0 }
    expect(input.getVector('x', 'y', out)).toBe(out)
    expect(out).toEqual({ x: 1, y: 1 })
  })

  it('works without a target or Gamepad API', () => {
    const input = new InputManager({ target: null, autoAttach: false })
    input.bind('jump', keyboard('Space'))
    expect(() => input.update()).not.toThrow()
    expect(input.isPressed('jump')).toBe(false)
    expect(input.gamepadCount).toBe(0)
    expect(input.isSupported).toBe(false)
  })

  it('detaches listeners', () => {
    const target = new FakeTarget()
    const input = new InputManager({ target })
    input.bind('jump', keyboard('Space'))
    input.detach()
    target.dispatchEvent(keyEvent('keydown', 'Space'))
    input.update(0)
    expect(input.isPressed('jump')).toBe(false)
  })

  it('validates constructor options', () => {
    expect(() => new InputManager({ target: {} as never })).toThrow(TypeError)
    expect(() => new InputManager({ autoAttach: 'yes' as never })).toThrow(TypeError)
    expect(() => new InputManager({ preventDefault: 1 as never })).toThrow(TypeError)
    expect(() => new InputManager({ keyboard: {} as never })).toThrow(TypeError)
    expect(() => new InputManager({ pointer: {} as never })).toThrow(TypeError)
  })
})
