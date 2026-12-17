/**
 * General-purpose collision queries: zero-allocation narrow-phase tests on
 * raw primitives (points, circles, AABBs, raycasts) plus a broad-phase
 * {@link CollisionWorld} built on `@engineweb/typed-spatial-hash`.
 *
 * @packageDocumentation
 */

export type * from './src/types.js'
export * from './src/narrow.js'
export * from './src/CollisionWorld.js'
export type { QueryResult } from '@engineweb/typed-spatial-hash'
