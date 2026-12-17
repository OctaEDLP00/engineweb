import type { FullscreenManagerOptions } from './types.js'

interface FullscreenDocumentLike {
  fullscreenEnabled?: boolean
  fullscreenElement?: Element | null
  documentElement?: Element | null
  exitFullscreen?: () => Promise<void> | void
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
  webkitCancelFullScreen?: () => Promise<void> | void
}

interface FullscreenElementLike {
  requestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void
  webkitRequestFullscreen?: () => Promise<void> | void
}

type FullscreenRequest = (options?: FullscreenOptions) => Promise<void> | void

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
  const like = doc as FullscreenDocumentLike
  if (like.fullscreenEnabled === false) return false
  if (typeof like.exitFullscreen === 'function') return true
  if (typeof like.webkitExitFullscreen === 'function') return true
  if (typeof like.webkitCancelFullScreen === 'function') return true
  const root = like.documentElement as FullscreenElementLike | null | undefined
  return (
    typeof root?.requestFullscreen === 'function' ||
    typeof root?.webkitRequestFullscreen === 'function'
  )
}

/**
 * Small, SSR-safe wrapper around the Fullscreen API.
 *
 * The manager keeps `isFullscreen` / `element` in sync with
 * `document.fullscreenElement` through `fullscreenchange` events, and reports
 * rejected requests, thrown values and `fullscreenerror` events through
 * `onError`. Environments without a document (SSR, workers) report
 * `isSupported === false` and every method resolves `false` instead of
 * throwing.
 *
 * @example
 * ```typescript
 * const fullscreen = new FullscreenManager({
 *   onChange: (active, element) => console.log(active, element),
 * })
 *
 * canvas.addEventListener('dblclick', () => fullscreen.toggle(canvas))
 * ```
 */
export class FullscreenManager {
  /** Whether the resolved document exposes the Fullscreen API. */
  readonly isSupported: boolean

  private readonly doc: Document | null
  private readonly defaultElement: Element | null
  private readonly onChange: FullscreenManagerOptions['onChange']
  private readonly onError: FullscreenManagerOptions['onError']
  private readonly autoAttach: boolean

  private target: EventTarget | null = null
  private current: Element | null = null
  private disposed = false

  constructor(options: FullscreenManagerOptions = {}) {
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
    if (options.autoAttach !== undefined && typeof options.autoAttach !== 'boolean') {
      throw new TypeError('autoAttach must be a boolean')
    }

    this.doc = resolveDocument(options.document)
    this.defaultElement = options.element ?? null
    this.onChange = options.onChange
    this.onError = options.onError
    this.autoAttach = options.autoAttach ?? true
    this.isSupported = detectSupport(this.doc)
    this.current = this.readElement()

    if (this.autoAttach) this.attach(options.target)
  }

  /** Whether the document is currently in fullscreen mode. */
  get isFullscreen(): boolean {
    return this.current !== null
  }

  /** Element currently displayed fullscreen, or `null`. */
  get element(): Element | null {
    return this.current
  }

  /**
   * Requests fullscreen for `element` (or the configured default element, or
   * `document.documentElement`).
   *
   * Resolves `true` when the request was accepted and `false` when the
   * environment is unsupported, the element cannot request fullscreen or the
   * request was rejected (the reason is forwarded to `onError`).
   */
  async request(element?: Element): Promise<boolean> {
    if (!this.isSupported || this.disposed) return false
    if (element !== undefined) assertElement(element, 'element')

    const target = element ?? this.defaultElement ?? this.doc?.documentElement ?? null
    if (!target) {
      this.reportError(new Error('fullscreen request requires an element'))
      return false
    }

    const like = target as FullscreenElementLike
    const request = (like.requestFullscreen ?? like.webkitRequestFullscreen) as
      FullscreenRequest | undefined
    if (typeof request !== 'function') {
      this.reportError(new TypeError('element does not support fullscreen requests'))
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
   * Exits fullscreen mode.
   *
   * Resolves `true` when the document is no longer fullscreen — including the
   * no-op case where it was not fullscreen to begin with — and `false` when the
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

    const like = doc as FullscreenDocumentLike
    const exit = (like.exitFullscreen ??
      like.webkitExitFullscreen ??
      like.webkitCancelFullScreen) as (() => Promise<void> | void) | undefined
    if (typeof exit !== 'function') {
      this.reportError(new TypeError('document does not support exiting fullscreen'))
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

  /** Enters fullscreen when windowed and exits it when fullscreen. */
  async toggle(element?: Element): Promise<boolean> {
    return this.readElement() === null ? this.request(element) : this.exit()
  }

  /**
   * Starts listening for `fullscreenchange` and `fullscreenerror` on `target`
   * (defaults to the resolved document). Calling it again with the same target
   * is a no-op.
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
    next.addEventListener('fullscreenchange', this.handleChange)
    next.addEventListener('fullscreenerror', this.handleError)
    this.target = next
  }

  /** Stops listening for fullscreen events. Safe to call repeatedly. */
  detach(): void {
    const target = this.target
    if (!target) return
    target.removeEventListener('fullscreenchange', this.handleChange)
    target.removeEventListener('fullscreenerror', this.handleError)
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

  private readElement(): Element | null {
    const doc = this.doc
    if (!doc) return null
    const like = doc as FullscreenDocumentLike
    return like.fullscreenElement ?? like.webkitFullscreenElement ?? null
  }

  private sync(): void {
    if (this.disposed) return
    const next = this.readElement()
    if (next === this.current) return
    this.current = next
    this.onChange?.(next !== null, next)
  }

  private reportError(error: unknown): void {
    this.onError?.(error)
  }
}
