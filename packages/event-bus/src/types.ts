/** Map of event name → payload type. */
export type EventMap = Record<string, unknown>

/** Union of the event names declared on an {@link EventBus}. */
export type EventKey<E> = Extract<keyof E, string>

/** Listener for one event type. */
export type EventListener<E, K extends EventKey<E>> = (payload: E[K]) => void

/** Listener that sees every event, with its name and payload. */
export type AnyEventListener<E> = (type: EventKey<E>, payload: E[EventKey<E>]) => void

/**
 * `emit` argument tuple: events whose payload includes `undefined` (or is
 * `void`) can be emitted without a value, the rest require one.
 */
export type EmitArgs<E, K extends EventKey<E>> =
  undefined extends E[K] ? [payload?: E[K]] : [payload: E[K]]

export interface EventBusOptions {
  /**
   * Called when a listener throws. The error is caught, the remaining
   * listeners still run, and `emit` keeps its "never throws" guarantee
   * (unless your handler itself throws).
   *
   * Without it, failures are reported through `console.error`.
   */
  onError?: (error: unknown, type: string, listener: unknown) => void
}
