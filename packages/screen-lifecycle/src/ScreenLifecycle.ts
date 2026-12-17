import type { ScreenLifecycleOptions } from './types.js'

const CALLBACK_KEYS = [
  'onVisibilityChange',
  'onPause',
  'onResume',
  'onFreeze',
  'onPageHide',
  'onPageShow',
] as const

/**
 * Pauses and resumes a game loop in response to visibility, focus and page
 * lifecycle transitions.
 *
 * Listens to `visibilitychange` on the document, `freeze` / `resume` from the
 * Page Lifecycle API, and `pagehide` / `pageshow` / `focus` / `blur` on the
 * target (usually `window`).
 *
 * `isPaused` becomes `true` when the page is hidden, frozen or unloaded and
 * `false` again when it becomes visible, resumes or is shown. `onPause` and
 * `onResume` are edge-triggered: they fire exactly once per transition, no
 * matter how many raw events arrive.
 *
 * The class is SSR safe — constructing it without a `document` or `target` is a
 * no-op and never throws a `ReferenceError`.
 *
 * @example
 * ```typescript
 * const lifecycle = new ScreenLifecycle({
 *   onPause: () => audio.suspend(),
 *   onResume: () => audio.resume(),
 * })
 *
 * function frame(now: number): void {
 *   if (!lifecycle.isPaused) world.update(now)
 *   requestAnimationFrame(frame)
 * }
 * ```
 */
export class ScreenLifecycle {
  readonly #document: Document | undefined
  readonly #onVisibilityChange: ((visible: boolean) => void) | undefined
  readonly #onPause: (() => void) | undefined
  readonly #onResume: (() => void) | undefined
  readonly #onFreeze: (() => void) | undefined
  readonly #onPageHide: (() => void) | undefined
  readonly #onPageShow: ((persisted: boolean) => void) | undefined

  #target: EventTarget | undefined
  #attachedTarget: EventTarget | undefined
  #attachedVisibilityTarget: EventTarget | undefined
  #attached = false
  #disposed = false

  #visible: boolean
  #focused = true
  #paused: boolean

  /**
   * @throws {TypeError} When `document` / `target` are not event targets or a
   * callback is not a function.
   */
  constructor(options: ScreenLifecycleOptions = {}) {
    validateOptions(options)

    const doc = options.document ?? (typeof document === 'undefined' ? undefined : document)
    const target = options.target ?? (typeof window === 'undefined' ? doc : (window as EventTarget))

    this.#document = doc
    this.#target = target
    this.#onVisibilityChange = options.onVisibilityChange
    this.#onPause = options.onPause
    this.#onResume = options.onResume
    this.#onFreeze = options.onFreeze
    this.#onPageHide = options.onPageHide
    this.#onPageShow = options.onPageShow

    this.#visible = doc ? !isHidden(doc) : true
    this.#paused = !this.#visible

    if (options.autoAttach !== false) this.attach()
  }

  /** Whether the document is currently visible. */
  get isVisible(): boolean {
    return this.#visible
  }

  /** Whether the window currently has focus. */
  get isFocused(): boolean {
    return this.#focused
  }

  /** Whether the game loop should stop updating. */
  get isPaused(): boolean {
    return this.#paused
  }

  /** Whether listeners are currently attached. */
  get isAttached(): boolean {
    return this.#attached
  }

  /**
   * Attaches listeners. Idempotent: calling it twice with the same target is a
   * no-op. Passing a different target detaches from the previous one first.
   *
   * Does nothing after {@link dispose} or when neither a document nor a target
   * is available. On attach, `isVisible` / `isPaused` are reconciled with the
   * current document state without firing callbacks.
   */
  attach(target?: EventTarget): void {
    if (this.#disposed) return

    const nextTarget = target ?? this.#target
    if (this.#attached) {
      if (nextTarget === this.#attachedTarget) return
      this.detach()
    }

    this.#target = nextTarget
    const visibilityTarget = this.#document ?? nextTarget
    if (!visibilityTarget && !nextTarget) return

    visibilityTarget?.addEventListener('visibilitychange', this.#handleVisibilityChange)
    nextTarget?.addEventListener('freeze', this.#handleFreeze)
    nextTarget?.addEventListener('resume', this.#handleResume)
    nextTarget?.addEventListener('pagehide', this.#handlePageHide)
    nextTarget?.addEventListener('pageshow', this.#handlePageShow)
    nextTarget?.addEventListener('focus', this.#handleFocus)
    nextTarget?.addEventListener('blur', this.#handleBlur)

    this.#attachedTarget = nextTarget
    this.#attachedVisibilityTarget = visibilityTarget
    this.#attached = true
    this.#syncState()
  }

  /** Detaches every listener. Safe to call when not attached. */
  detach(): void {
    if (!this.#attached) return

    this.#attachedVisibilityTarget?.removeEventListener(
      'visibilitychange',
      this.#handleVisibilityChange,
    )

    const target = this.#attachedTarget
    target?.removeEventListener('freeze', this.#handleFreeze)
    target?.removeEventListener('resume', this.#handleResume)
    target?.removeEventListener('pagehide', this.#handlePageHide)
    target?.removeEventListener('pageshow', this.#handlePageShow)
    target?.removeEventListener('focus', this.#handleFocus)
    target?.removeEventListener('blur', this.#handleBlur)

    this.#attachedTarget = undefined
    this.#attachedVisibilityTarget = undefined
    this.#attached = false
  }

  /** Detaches listeners and makes the instance inert. */
  dispose(): void {
    this.detach()
    this.#disposed = true
  }

  /** Pauses manually. Fires `onPause` only when the state actually changes. */
  pause(): void {
    this.#setPaused(true)
  }

  /** Resumes manually. Fires `onResume` only when the state actually changes. */
  resume(): void {
    this.#setPaused(false)
  }

  #setPaused(paused: boolean): void {
    if (this.#paused === paused) return
    this.#paused = paused
    if (paused) this.#onPause?.()
    else this.#onResume?.()
  }

  /**
   * Reconciles state with the document when listeners are attached. Silent by
   * design: attaching is not an observed transition, so callbacks do not fire.
   */
  #syncState(): void {
    if (!this.#document) return
    this.#visible = !isHidden(this.#document)
    this.#paused = !this.#visible
  }

  readonly #handleVisibilityChange = (): void => {
    const visible = !isHidden(this.#document ?? this.#target)
    if (visible === this.#visible) return

    this.#visible = visible
    this.#onVisibilityChange?.(visible)
    this.#setPaused(!visible)
  }

  readonly #handleFreeze = (): void => {
    this.#onFreeze?.()
    this.#setPaused(true)
  }

  readonly #handleResume = (): void => {
    this.#setPaused(false)
  }

  readonly #handlePageHide = (): void => {
    this.#onPageHide?.()
    this.#setPaused(true)
  }

  readonly #handlePageShow = (event: Event): void => {
    const persisted = (event as Event & { persisted?: boolean }).persisted === true
    this.#onPageShow?.(persisted)
    this.#setPaused(false)
  }

  readonly #handleFocus = (): void => {
    this.#focused = true
  }

  readonly #handleBlur = (): void => {
    this.#focused = false
  }
}

function isHidden(source: EventTarget | undefined): boolean {
  if (!source) return false
  const candidate = source as EventTarget & { hidden?: boolean; visibilityState?: string }
  if (typeof candidate.hidden === 'boolean') return candidate.hidden
  return candidate.visibilityState === 'hidden'
}

function isEventTarget(value: unknown): value is EventTarget {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as EventTarget
  return (
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
  )
}

function validateOptions(options: ScreenLifecycleOptions): void {
  if (options.document !== undefined && !isEventTarget(options.document)) {
    throw new TypeError('`document` must be a Document-like EventTarget.')
  }
  if (options.target !== undefined && !isEventTarget(options.target)) {
    throw new TypeError('`target` must be an EventTarget.')
  }
  for (const key of CALLBACK_KEYS) {
    const callback = options[key]
    if (callback !== undefined && typeof callback !== 'function') {
      throw new TypeError(`\`${key}\` must be a function.`)
    }
  }
}
