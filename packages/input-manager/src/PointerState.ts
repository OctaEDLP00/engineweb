interface RectLike {
  left: number
  top: number
  width: number
  height: number
}

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0
  return (
    value < -1 ? -1
    : value > 1 ? 1
    : value
  )
}

function readRect(target: EventTarget | null): RectLike | null {
  if (!target) return null
  const element = target as { getBoundingClientRect?: () => RectLike }
  if (typeof element.getBoundingClientRect !== 'function') return null
  const rect = element.getBoundingClientRect()
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
  return rect
}

/**
 * Pointer state shared by mouse, pen and touch.
 *
 * Coordinates are in CSS pixels relative to the target; {@link normalizedX}
 * and {@link normalizedY} map the target rectangle to `[-1, 1]`. Call
 * {@link commit} once per frame to move pending buttons into the edge masks
 * and refresh deltas.
 */
export class PointerState {
  /** Latest horizontal position in CSS pixels. */
  x = 0
  /** Latest vertical position in CSS pixels. */
  y = 0
  /** Horizontal position normalized to `[-1, 1]` inside the target. */
  normalizedX = 0
  /** Vertical position normalized to `[-1, 1]` inside the target (top → bottom). */
  normalizedY = 0
  /** Horizontal movement since the previous {@link commit}. */
  deltaX = 0
  /** Vertical movement since the previous {@link commit}. */
  deltaY = 0
  /** Accumulated wheel delta for the current frame. */
  wheel = 0
  /** Bitmask of buttons currently held. */
  buttons = 0
  /** Bitmask of buttons that went down since the previous {@link commit}. */
  justPressed = 0
  /** Bitmask of buttons that went up since the previous {@link commit}. */
  justReleased = 0

  private target: EventTarget | null = null
  private lastX = 0
  private lastY = 0
  private pendingDown = 0
  private pendingUp = 0
  private pendingWheel = 0

  /** Starts listening for pointer events on `target`. */
  attach(target: EventTarget): void {
    if (!target || typeof target.addEventListener !== 'function') {
      throw new TypeError('pointer target must be an EventTarget')
    }
    if (this.target === target) return
    this.detach()
    target.addEventListener('pointerdown', this.handleDown)
    target.addEventListener('pointerup', this.handleUp)
    target.addEventListener('pointercancel', this.handleCancel)
    target.addEventListener('pointerleave', this.handleCancel)
    target.addEventListener('pointermove', this.handleMove)
    target.addEventListener('wheel', this.handleWheel)
    this.target = target
  }

  /** Stops listening for pointer events. */
  detach(): void {
    const target = this.target
    if (!target) return
    target.removeEventListener('pointerdown', this.handleDown)
    target.removeEventListener('pointerup', this.handleUp)
    target.removeEventListener('pointercancel', this.handleCancel)
    target.removeEventListener('pointerleave', this.handleCancel)
    target.removeEventListener('pointermove', this.handleMove)
    target.removeEventListener('wheel', this.handleWheel)
    this.target = null
  }

  /** Moves pending events into the current frame's edges and deltas. */
  commit(): void {
    this.justPressed = this.pendingDown
    this.justReleased = this.pendingUp
    this.pendingDown = 0
    this.pendingUp = 0
    this.deltaX = this.x - this.lastX
    this.deltaY = this.y - this.lastY
    this.lastX = this.x
    this.lastY = this.y
    this.wheel = this.pendingWheel
    this.pendingWheel = 0
  }

  /** Whether a pointer button is currently held. */
  isDown(button: number): boolean {
    return (this.buttons & (1 << button)) !== 0
  }

  /** Whether a pointer button went down since the previous {@link commit}. */
  isJustPressed(button: number): boolean {
    return (this.justPressed & (1 << button)) !== 0
  }

  /** Whether a pointer button went up since the previous {@link commit}. */
  isJustReleased(button: number): boolean {
    return (this.justReleased & (1 << button)) !== 0
  }

  /** Normalized pointer axis: `'x'` left → right, `'y'` top → bottom. */
  axis(axis: 'x' | 'y'): number {
    return axis === 'x' ? this.normalizedX : this.normalizedY
  }

  /** Clears position, buttons and pending edges. */
  reset(): void {
    this.x = 0
    this.y = 0
    this.normalizedX = 0
    this.normalizedY = 0
    this.deltaX = 0
    this.deltaY = 0
    this.wheel = 0
    this.buttons = 0
    this.justPressed = 0
    this.justReleased = 0
    this.lastX = 0
    this.lastY = 0
    this.pendingDown = 0
    this.pendingUp = 0
    this.pendingWheel = 0
  }

  private updatePosition(event: PointerEvent): void {
    const clientX = Number.isFinite(event.clientX) ? event.clientX : this.x
    const clientY = Number.isFinite(event.clientY) ? event.clientY : this.y
    this.x = clientX
    this.y = clientY
    const rect = readRect(this.target)
    if (!rect) {
      this.normalizedX = 0
      this.normalizedY = 0
      return
    }
    this.normalizedX = clampAxis(((clientX - rect.left) / rect.width) * 2 - 1)
    this.normalizedY = clampAxis(((clientY - rect.top) / rect.height) * 2 - 1)
  }

  private press(button: number): void {
    if (!Number.isInteger(button) || button < 0 || button > 30) return
    const mask = 1 << button
    if (this.buttons & mask) return
    this.buttons |= mask
    this.pendingDown |= mask
  }

  private release(button: number): void {
    if (!Number.isInteger(button) || button < 0 || button > 30) return
    const mask = 1 << button
    if (!(this.buttons & mask)) return
    this.buttons &= ~mask
    this.pendingUp |= mask
  }

  private releaseAll(): void {
    this.pendingUp |= this.buttons
    this.buttons = 0
  }

  private readonly handleDown = (event: Event): void => {
    const pointerEvent = event as PointerEvent
    this.updatePosition(pointerEvent)
    this.press(pointerEvent.button)
  }

  private readonly handleUp = (event: Event): void => {
    const pointerEvent = event as PointerEvent
    this.updatePosition(pointerEvent)
    this.release(pointerEvent.button)
  }

  private readonly handleCancel = (): void => {
    this.releaseAll()
  }

  private readonly handleMove = (event: Event): void => {
    this.updatePosition(event as PointerEvent)
  }

  private readonly handleWheel = (event: Event): void => {
    const wheelEvent = event as WheelEvent
    if (Number.isFinite(wheelEvent.deltaY)) this.pendingWheel += wheelEvent.deltaY
  }
}
