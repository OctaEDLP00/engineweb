/**
 * Options accepted by {@link FullscreenManager}.
 */
export interface FullscreenManagerOptions {
  /**
   * Document to drive. Defaults to the global `document` when available and to
   * `null` on the server. Useful to test against a fake document.
   */
  document?: Document
  /**
   * Event target that receives `fullscreenchange` / `fullscreenerror`.
   * Defaults to the resolved document.
   */
  target?: EventTarget
  /**
   * Element requested by {@link FullscreenManager.request} when no argument is
   * passed. Defaults to `document.documentElement`.
   */
  element?: Element
  /**
   * Attach the fullscreen listeners in the constructor. Defaults to `true`.
   */
  autoAttach?: boolean
  /**
   * Called once per fullscreen state transition, with the new state and the
   * element that is fullscreen (or `null`).
   */
  onChange?: (isFullscreen: boolean, element: Element | null) => void
  /**
   * Called with the rejection reason, the thrown value or the
   * `fullscreenerror` event. Unsupported environments do not call it.
   */
  onError?: (error: unknown) => void
}
