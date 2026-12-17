/**
 * Typed publish/subscribe event bus for games: compile-time checked event
 * names and payloads, wildcard listeners, `once` handlers, error isolation
 * and mutation-safe, allocation-free dispatch.
 *
 * @packageDocumentation
 */

export type * from './src/types.js'
export * from './src/EventBus.js'
