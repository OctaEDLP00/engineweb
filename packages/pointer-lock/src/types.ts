/**
 * Options accepted by {@link PointerLock}.
 */
export interface PointerLockOptions {
  /**
   * Document to drive. Defaults to the global `document` when available and to
   * `null` on the server. Useful to test against a fake document.
   */
  document?: Document
  /**
   * Event target that receives `pointerlockchange` / `pointerlockerror` and
   * `mousemove`. Defaults to the resolved document.
   */
  target?: EventTarget
  /**
   * Element requested by {@link PointerLock.request} when no argument is
   * passed. Defaults to `document.documentElement`.
   */
  element?: Element
  /**
   * Attach the pointer lock listeners in the constructor. Defaults to `true`.
   */
  autoAttach?: boolean
  /**
   * Called once per lock state transition, with the new state and the locked
   * element (or `null`).
   */
  onChange?: (isLocked: boolean, element: Element | null) => void
  /**
   * Called with the rejection reason, the thrown value or the
   * `pointerlockerror` event. Unsupported environments do not call it.
   */
  onError?: (error: unknown) => void
  /**
   * Called for every `mousemove` received while locked, with the raw per-event
   * deltas.
   */
  onMove?: (movementX: number, movementY: number) => void
}
