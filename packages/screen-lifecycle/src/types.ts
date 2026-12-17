/** Options accepted by {@link ScreenLifecycle}. */
export interface ScreenLifecycleOptions {
  /** Document used for visibility state. Defaults to the global `document`. */
  document?: Document
  /** Event target for page lifecycle and focus events. Defaults to `window`. */
  target?: EventTarget
  /** Attach listeners immediately. Defaults to `true`. */
  autoAttach?: boolean
  /** Called whenever the document becomes visible or hidden. */
  onVisibilityChange?: (visible: boolean) => void
  /** Called once when the game transitions from running to paused. */
  onPause?: () => void
  /** Called once when the game transitions from paused to running. */
  onResume?: () => void
  /** Called on every Page Lifecycle `freeze` event. */
  onFreeze?: () => void
  /** Called on every Page Lifecycle `pagehide` event. */
  onPageHide?: () => void
  /** Called on every `pageshow` event with its `persisted` flag. */
  onPageShow?: (persisted: boolean) => void
}
