import type { SpatialSource } from './SpatialSource.js'

/**
 * Handle for a single buffer playback started by {@link AudioBus.play}.
 *
 * The handle owns the source/gain pair (and an optional spatial chain) and
 * tears them down when the source ends naturally or when {@link stop} is
 * called. `ended` always settles — never rejects.
 */
export class AudioPlayback {
  /** Native buffer source feeding this playback. */
  readonly source: AudioBufferSourceNode
  /** Per-playback volume node. */
  readonly gain: GainNode
  /** Resolves when the source ends or {@link stop} is called. */
  readonly ended: Promise<void>

  private readonly spatial: SpatialSource | null
  private readonly onEnded: (playback: AudioPlayback) => void
  private resolveEnded: () => void = () => {}
  private finalized = false
  private stopped = false

  /**
   * @internal Handles are created by `AudioBus.play`; construct them through
   * the bus so bookkeeping and teardown stay consistent.
   */
  constructor(
    source: AudioBufferSourceNode,
    gain: GainNode,
    spatial: SpatialSource | null,
    onEnded: (playback: AudioPlayback) => void,
  ) {
    this.source = source
    this.gain = gain
    this.spatial = spatial
    this.onEnded = onEnded
    this.ended = new Promise<void>(resolve => {
      this.resolveEnded = resolve
    })
    this.source.onended = () => {
      this.finalize()
      this.resolveEnded()
    }
  }

  /**
   * Stops the source and releases its nodes. Idempotent; safe to call after
   * natural completion or after `dispose()`.
   */
  stop(): void {
    if (this.stopped) return
    this.stopped = true
    try {
      this.source.stop()
    } catch {
      // Already stopped or never started.
    }
    this.finalize()
    this.resolveEnded()
  }

  private finalize(): void {
    if (this.finalized) return
    this.finalized = true
    this.stopped = true
    try {
      this.source.disconnect()
    } catch {
      // Already disconnected.
    }
    try {
      this.gain.disconnect()
    } catch {
      // Already disconnected.
    }
    this.spatial?.disconnect()
    this.onEnded(this)
  }
}
