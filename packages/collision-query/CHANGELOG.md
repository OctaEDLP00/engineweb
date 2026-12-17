# @engineweb/collision-query

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/collision-query`: general-purpose collision queries. Zero-allocation narrow-phase functions on raw primitives (`pointInCircle`, `pointInAabb`, `circlesOverlap`, `aabbOverlap`, `circleAabbOverlap`, `closestPointOnAabb`, `raycastAabb`, `raycastCircle`) plus a `CollisionWorld` broad-phase built on `@engineweb/typed-spatial-hash` with `setPoint`/`setCircle`/`setAabb`/`translate`, `queryPoint`/`queryCircle`/`queryAabb` (reused, compacted `QueryResult`), `forEachOverlap` pair detection and `overlaps()`. The broad-phase radius is expanded provably by query and entity circumradii so no overlapping shape is ever missed.

## 0.0.1

Initial release.
