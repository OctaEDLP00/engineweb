/**
 * Web Audio graph engine for games: named buses, routing, insert effects,
 * spatial sources and a deterministic disposal lifecycle on top of the
 * native `AudioContext`.
 *
 * Procedural synthesis itself lives in `@engineweb/audio-synthesis`; this
 * package owns the graph around it.
 *
 * @packageDocumentation
 */

export type * from './src/types/index.js'
export * from './src/AudioEngine.js'
export * from './src/AudioBus.js'
export * from './src/AudioPlayback.js'
export * from './src/SpatialSource.js'
export * from './src/effects.js'
