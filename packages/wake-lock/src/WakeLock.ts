import type { WakeLockOptions, WakeLockType } from './types/index.js'

/** Minimal shape of `navigator.wakeLock`, duck-typed for tests and older hosts. */
interface WakeLockManager {
  request(type?: WakeLockType): Promise<WakeLockSentinel>
}

function resolveNavigator(provided?: Navigator): Navigator | undefined {
  if (provided) return provided
  const scope = globalThis as { navigator?: Navigator }
  return scope.navigator
}

function resolveDocument(provided?: Document): Document | undefined {
  if (provided) return provided
  const scope = globalThis as { document?: Document }
  return scope.document
}

function readWakeLock(nav: Navigator | undefined): WakeLockManager | undefined {
  if (!nav) return undefined
  try {
    const wakeLock = (nav as unknown as { wakeLock?: WakeLockManager }).wakeLock
    return typeof wakeLock?.request === 'function' ? wakeLock : undefined
  } catch {
    return undefined
  }
}

/**
 * Keeps the screen awake with the Screen Wake Lock API and re-acquires the
 * lock automatically when the page becomes visible again.
 *
 * The class is SSR-safe: without `navigator.wakeLock` it reports
 * {@link isSupported} `false` and `request`/`release` resolve to `false`
 * instead of throwing. `navigator` and `document` can be injected for tests.
 *
 * With the default `autoReacquire: true`, the constructor attaches a
 * `visibilitychange` listener immediately. Call {@link detach} to pause that
 * behaviour temporarily, or {@link dispose} to detach and release in one step.
 *
 * @example
 * ```typescript
 * const wakeLock = new WakeLock()
 * await wakeLock.request()
 *
 * document.addEventListener('visibilitychange', () => {
 *   // Optional: the class already re-acquires on its own.
 *   console.log(wakeLock.isActive)
 * })
 * ```
 */
export class WakeLock {
  /** Lock type requested from the platform. */
  readonly type: WakeLockType = 'screen'

  /** Whether `navigator.wakeLock.request` is available. */
  readonly isSupported: boolean

  private readonly wakeLock: WakeLockManager | undefined
  private readonly doc: Document | undefined
  private readonly autoReacquire: boolean
  private readonly onRelease: (() => void) | undefined
  private readonly onError: ((error: unknown) => void) | undefined

  private sentinel: WakeLockSentinel | null = null
  private releaseHandler: (() => void) | null = null
  private wanted = false
  private pending = false
  private attached = false

  /**
   * @param options Optional navigator/document overrides and lifecycle hooks.
   * @throws {TypeError} When options or one of its fields has an invalid shape.
   */
  constructor(options: WakeLockOptions = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('WakeLock options must be an object')
    }
    if (
      options.navigator !== undefined &&
      (options.navigator === null || typeof options.navigator !== 'object')
    ) {
      throw new TypeError('navigator must be an object')
    }
    if (
      options.document !== undefined &&
      (options.document === null || typeof options.document !== 'object')
    ) {
      throw new TypeError('document must be an object')
    }
    if (options.autoReacquire !== undefined && typeof options.autoReacquire !== 'boolean') {
      throw new TypeError('autoReacquire must be a boolean')
    }
    if (options.onRelease !== undefined && typeof options.onRelease !== 'function') {
      throw new TypeError('onRelease must be a function')
    }
    if (options.onError !== undefined && typeof options.onError !== 'function') {
      throw new TypeError('onError must be a function')
    }

    this.wakeLock = readWakeLock(resolveNavigator(options.navigator))
    this.doc = resolveDocument(options.document)
    this.autoReacquire = options.autoReacquire ?? true
    this.onRelease = options.onRelease
    this.onError = options.onError
    this.isSupported = this.wakeLock !== undefined

    if (this.autoReacquire) this.attach()
  }

  /** Whether a sentinel is currently held and not released. */
  get isActive(): boolean {
    return this.sentinel !== null && !this.sentinel.released
  }

  /**
   * Requests a screen wake lock.
   *
   * Calling this while a lock is already active is a no-op that resolves to
   * `true`. A failed request resolves to `false` and reports through
   * `onError`; it never rejects.
   *
   * @param type Lock type. Only `'screen'` is defined by the API.
   * @returns `true` when the sentinel was acquired, `false` when unsupported,
   * already pending, or rejected by the platform.
   * @throws {TypeError} When `type` is not `'screen'`.
   */
  async request(type: WakeLockType = 'screen'): Promise<boolean> {
    if (type !== 'screen') {
      throw new TypeError("wake lock type must be 'screen'")
    }

    const wakeLock = this.wakeLock
    if (!wakeLock) return false

    this.wanted = true
    if (this.sentinel && !this.sentinel.released) return true
    if (this.pending) return false

    this.clearStaleSentinel()
    this.pending = true

    try {
      const sentinel = await wakeLock.request(type)

      // An explicit release() may have happened while the request was in
      // flight; do not keep a lock the caller no longer wants.
      if (!this.wanted) {
        try {
          await sentinel.release()
        } catch (error) {
          this.onError?.(error)
        }
        return false
      }

      const handler = (): void => {
        sentinel.removeEventListener('release', handler)
        if (this.releaseHandler === handler) this.releaseHandler = null
        if (this.sentinel === sentinel) this.sentinel = null
        this.onRelease?.()
      }

      this.sentinel = sentinel
      this.releaseHandler = handler
      sentinel.addEventListener('release', handler)

      if (sentinel.released) {
        handler()
        return false
      }

      return true
    } catch (error) {
      this.onError?.(error)
      return false
    } finally {
      this.pending = false
    }
  }

  /**
   * Releases the current sentinel and clears the "wanted" flag so that
   * `autoReacquire` does not request it again.
   *
   * @returns `true` when a sentinel was held and released, `false` when
   * nothing was active or the platform rejected the release.
   */
  async release(): Promise<boolean> {
    this.wanted = false

    const sentinel = this.sentinel
    if (!sentinel) return false

    const handler = this.releaseHandler
    this.sentinel = null
    this.releaseHandler = null
    if (handler) sentinel.removeEventListener('release', handler)

    if (sentinel.released) {
      this.onRelease?.()
      return true
    }

    try {
      await sentinel.release()
      this.onRelease?.()
      return true
    } catch (error) {
      this.onError?.(error)
      return false
    }
  }

  /**
   * Starts listening for `visibilitychange`. Idempotent; no-op when no
   * document is available.
   */
  attach(): void {
    if (this.attached) return
    const doc = this.doc
    if (!doc || typeof doc.addEventListener !== 'function') return
    doc.addEventListener('visibilitychange', this.handleVisibility)
    this.attached = true
  }

  /**
   * Stops listening for `visibilitychange`. Idempotent; the current sentinel
   * is left untouched.
   */
  detach(): void {
    if (!this.attached) return
    const doc = this.doc
    this.attached = false
    if (!doc) return
    doc.removeEventListener('visibilitychange', this.handleVisibility)
  }

  /**
   * Detaches the visibility listener and releases the current sentinel.
   * The release promise is intentionally not awaited.
   */
  dispose(): void {
    this.detach()
    this.wanted = false
    void this.release()
  }

  private readonly handleVisibility = (): void => {
    if (!this.autoReacquire || !this.wanted || this.pending) return
    const doc = this.doc
    if (!doc || doc.visibilityState !== 'visible') return
    if (this.sentinel && !this.sentinel.released) return
    void this.request()
  }

  private clearStaleSentinel(): void {
    const sentinel = this.sentinel
    if (!sentinel) return
    const handler = this.releaseHandler
    this.sentinel = null
    this.releaseHandler = null
    if (handler) sentinel.removeEventListener('release', handler)
  }
}
