/** Wake lock types exposed by the Screen Wake Lock API. */
export type WakeLockType = 'screen'

/** Construction options for {@link WakeLock}. */
export interface WakeLockOptions {
  /**
   * Navigator-like object used to read `wakeLock`. Defaults to
   * `globalThis.navigator`; inject a fake in Node or tests.
   */
  navigator?: Navigator
  /**
   * Document-like object used for `visibilitychange` and `visibilityState`.
   * Defaults to `globalThis.document`.
   */
  document?: Document
  /**
   * Re-request the lock when the page becomes visible after the browser
   * released it. Default: `true`.
   */
  autoReacquire?: boolean
  /** Called whenever the sentinel is released, by the browser or explicitly. */
  onRelease?: () => void
  /** Called with the rejection reason when `request()` or `release()` fails. */
  onError?: (error: unknown) => void
}
