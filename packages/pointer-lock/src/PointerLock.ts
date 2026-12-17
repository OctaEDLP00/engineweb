import type { PointerLockOptions } from './types.js'

interface PointerLockDocumentLike {
  pointerLockElement?: Element | null
  exitPointerLock?: () => Promise<void> | void
  documentElement?: Element | null
}

interface PointerLockElementLike {
  requestPointerLock?: () => Promise<void> | void
}

function isEventTargetLike(value: unknown): value is EventTarget {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<EventTarget>
  return (
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
  )
}

function assertElement(value: unknown, name: string): asserts value is Element {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError(`${name} must be an Element`)
  }
}

function assertCallback(value: unknown, name: string): void {
  if (value !== undefined && typeof value !== 'function') {
    throw new TypeError(`${name} must be a function`)
  }
}

function resolveDocument(option: Document | undefined): Document | null {
  if (option !== undefined) {
    if (!isEventTargetLike(option)) {
      throw new TypeError('document must be an EventTarget')
    }
    return option
  }
  return typeof document === 'undefined' ? null : document
}

function detectSupport(doc: Document | null): boolean {
  if (!doc) return false
  const like = doc as PointerLockDocumentLike
  if (typeof like.exitPointerLock === 'function') return true
  const root = like.documentElement as PointerLockElementLike | null | undefined
  return typeof root?.requestPointerLock === 'function'
}

/**
 * Minimal, SSR-safe wrapper around the Pointer Lock API.
 *
 * It tracks `document.pointerLockElement` through `pointerlockchange` events,
 * forwards `pointerlockerror` events to `onError` and accumulates relative
 * mouse movement while locked so a game loop can consume it once per frame
 * without allocating.
 *
 * Environments without a document (SSR, workers) report
 * `isSupported === false` and every method resolves `false` instead of
 * throwing.
 *
 * @example
 * ```typescript
 * const lock = new PointerLock({ onMove: (x, y) => aim(x, y) })
 *
 * canvas.addEventListener('click', () => lock.request(canvas))
 *
 * function frame(): void {
 *   const { x, y } = lock.consumeMovement()
 *   if (x !== 0 || y !== 0) rotateCamera(x, y)
 *   requestAnimationFrame(frame)
 * }
 * ```
 */
export class PointerLock {
  /** Whether the resolved document exposes the Pointer Lock API. */
  readonly isSupported: boolean

  private readonly doc: Document | null
  private readonly defaultElement: Element | null
  private readonly onChange: PointerLockOptions['onChange']
  private readonly onError: PointerLockOptions['onError']
  private readonly onMove: PointerLockOptions['onMove']
  private readonly autoAttach: boolean
  private readonly scratch = { x: 0, y: 0 }

  private target: EventTarget | null = null
  private current: Element | null = null
  private accumulatedX = 0
  private accumulatedY = 0
  private disposed = false

  constructor(options: PointerLockOptions = {}) {
    if (typeof options !== 'object' || options === null) {
      throw new TypeError('options must be an object')
    }
    if (options.target !== undefined && !isEventTargetLike(options.target)) {
      throw new TypeError('target must be an EventTarget')
    }
    if (options.element !== undefined) {
      assertElement(options.element, 'element')
    }
    assertCallback(options.onChange, 'onChange')
    assertCallback(options.onError, 'onError')
    assertCallback(options.onMove, 'onMove')
    if (options.autoAttach !== undefined && typeof options.autoAttach !== 'boolean') {
      throw new TypeError('autoAttach must be a boolean')
    }

    this.doc = resolveDocument(options.document)
    this.defaultElement = options.element ?? null
    this.onChange = options.onChange
    this.onError = options.onError
    this.onMove = options.onMove
    this.autoAttach = options.autoAttach ?? true
    this.isSupported = detectSupport(this.doc)
    this.current = this.readElement()

    if (this.autoAttach) this.attach(options.target)
  }

  /** Whether the pointer is currently locked to an element. */
  get isLocked(): boolean {
    return this.current !== null
  }

  /** Element currently holding the pointer lock, or `null`. */
  get element(): Element | null {
    return this.current
  }

  /** Horizontal movement accumulated since the last {@link consumeMovement}. */
  get movementX(): number {
    return this.accumulatedX
  }

  /** Vertical movement accumulated since the last {@link consumeMovement}. */
  get movementY(): number {
    return this.accumulatedY
  }

  /**
   * Requests the pointer lock for `element` (or the configured default
   * element, or `document.documentElement`).
   *
   * Resolves `true` when the request was accepted and `false` when the
   * environment is unsupported, the element cannot lock the pointer or the
   * request was rejected (the reason is forwarded to `onError`).
   */
  async request(element?: Element): Promise<boolean> {
    if (!this.isSupported || this.disposed) return false
    if (element !== undefined) assertElement(element, 'element')

    const target = element ?? this.defaultElement ?? this.doc?.documentElement ?? null
    if (!target) {
      this.reportError(new Error('pointer lock request requires an element'))
      return false
    }

    const request = (target as PointerLockElementLike).requestPointerLock
    if (typeof request !== 'function') {
      this.reportError(new TypeError('element does not support pointer lock'))
      return false
    }

    try {
      const result = request.call(target)
      if (result && typeof result.then === 'function') await result
      this.sync()
      return true
    } catch (error) {
      this.reportError(error)
      return false
    }
  }

  /**
   * Releases the pointer lock.
   *
   * Resolves `true` when the pointer is no longer locked — including the no-op
   * case where it was not locked to begin with — and `false` when the
   * environment is unsupported or the exit was rejected.
   */
  async exit(): Promise<boolean> {
    if (!this.isSupported || this.disposed) return false
    const doc = this.doc
    if (!doc) return false
    if (this.readElement() === null) {
      this.sync()
      return true
    }

    const exit = (doc as PointerLockDocumentLike).exitPointerLock
    if (typeof exit !== 'function') {
      this.reportError(new TypeError('document does not support exiting pointer lock'))
      return false
    }

    try {
      const result = exit.call(doc)
      if (result && typeof result.then === 'function') await result
      this.sync()
      return true
    } catch (error) {
      this.reportError(error)
      return false
    }
  }

  /**
   * Returns the movement accumulated since the previous call and resets it.
   *
   * The returned object is the internal scratch object unless `out` is given,
   * so per-frame usage allocates nothing:
   *
   * ```typescript
   * const { x, y } = lock.consumeMovement()
   * ```
   */
  consumeMovement(out: { x: number; y: number } = this.scratch): { x: number; y: number } {
    if (typeof out !== 'object' || out === null) {
      throw new TypeError('out must be a mutable object')
    }
    out.x = this.accumulatedX
    out.y = this.accumulatedY
    this.accumulatedX = 0
    this.accumulatedY = 0
    return out
  }

  /**
   * Starts listening for `pointerlockchange`, `pointerlockerror` and
   * `mousemove` on `target` (defaults to the resolved document). Calling it
   * again with the same target is a no-op.
   */
  attach(target?: EventTarget): void {
    if (this.disposed) return
    const next = target ?? this.doc
    if (!next) return
    if (!isEventTargetLike(next)) {
      throw new TypeError('target must be an EventTarget')
    }
    if (this.target === next) return
    this.detach()
    next.addEventListener('pointerlockchange', this.handleChange)
    next.addEventListener('pointerlockerror', this.handleError)
    next.addEventListener('mousemove', this.handleMove)
    this.target = next
  }

  /** Stops listening for pointer lock and mouse events. Safe to call repeatedly. */
  detach(): void {
    const target = this.target
    if (!target) return
    target.removeEventListener('pointerlockchange', this.handleChange)
    target.removeEventListener('pointerlockerror', this.handleError)
    target.removeEventListener('mousemove', this.handleMove)
    this.target = null
  }

  /** Detaches the listeners and makes the manager inert. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.detach()
  }

  private readonly handleChange = (): void => {
    this.sync()
  }

  private readonly handleError = (event: Event): void => {
    this.reportError(event)
  }

  private readonly handleMove = (event: MouseEvent): void => {
    if (this.disposed || !this.isLocked) return
    const x = Number.isFinite(event.movementX) ? event.movementX : 0
    const y = Number.isFinite(event.movementY) ? event.movementY : 0
    this.accumulatedX += x
    this.accumulatedY += y
    this.onMove?.(x, y)
  }

  private readElement(): Element | null {
    const doc = this.doc
    if (!doc) return null
    return (doc as PointerLockDocumentLike).pointerLockElement ?? null
  }

  private sync(): void {
    if (this.disposed) return
    const next = this.readElement()
    if (next === this.current) return
    this.current = next
    this.accumulatedX = 0
    this.accumulatedY = 0
    this.onChange?.(next !== null, next)
  }

  private reportError(error: unknown): void {
    this.onError?.(error)
  }
}
