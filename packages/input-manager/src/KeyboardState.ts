/**
 * Tracks held keys and edge transitions without allocating per frame.
 *
 * Feed it `keydown` / `keyup` events, then call {@link commit} once per frame
 * (before reading state) so edges refer to the previous frame.
 */
export class KeyboardState {
  private readonly down = new Set<string>()
  private readonly justDown = new Set<string>()
  private readonly justUp = new Set<string>()
  private readonly pendingDown = new Set<string>()
  private readonly pendingUp = new Set<string>()

  /** Handles a native `keydown` event. Repeat events are ignored. */
  handleKeyDown(event: KeyboardEvent): void {
    const code = event.code
    if (!code) return
    if (this.down.has(code)) return
    this.down.add(code)
    this.pendingDown.add(code)
  }

  /** Handles a native `keyup` event. */
  handleKeyUp(event: KeyboardEvent): void {
    const code = event.code
    if (!code) return
    if (this.down.delete(code)) this.pendingUp.add(code)
  }

  /** Moves pending events into the current frame's edge sets. */
  commit(): void {
    this.justDown.clear()
    this.justUp.clear()
    for (const code of this.pendingDown) this.justDown.add(code)
    for (const code of this.pendingUp) this.justUp.add(code)
    this.pendingDown.clear()
    this.pendingUp.clear()
  }

  /** Whether a key is currently held. */
  isDown(code: string): boolean {
    return this.down.has(code)
  }

  /** Whether a key went down since the previous {@link commit}. */
  isJustPressed(code: string): boolean {
    return this.justDown.has(code)
  }

  /** Whether a key went up since the previous {@link commit}. */
  isJustReleased(code: string): boolean {
    return this.justUp.has(code)
  }

  /**
   * Digital axis from two keys.
   *
   * @returns `1` when `positive` is held, `-1` when `negative` is held,
   * `0` when neither or both are held.
   */
  axis(negative: string, positive: string): number {
    const positiveDown = this.down.has(positive) ? 1 : 0
    const negativeDown = this.down.has(negative) ? 1 : 0
    return positiveDown - negativeDown
  }

  /** Clears held keys and pending edges (for example on window blur). */
  clear(): void {
    this.down.clear()
    this.justDown.clear()
    this.justUp.clear()
    this.pendingDown.clear()
    this.pendingUp.clear()
  }
}
