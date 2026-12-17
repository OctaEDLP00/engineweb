# `@engineweb/collision-query`

General-purpose collision queries for games — zero-allocation narrow-phase tests on raw primitives (points, circles, AABBs, raycasts) plus a broad-phase `CollisionWorld` built on [`@engineweb/typed-spatial-hash`](../typed-spatial-hash).

The only partitioning structure in this package is `typed-spatial-hash`: `CollisionWorld` adds shape storage, a provably-safe broad-phase expansion and exact narrow-phase filtering on top of it — no second grid, no duplicated spatial index.

## Features

- **Narrow phase on primitives** — `pointInCircle`, `pointInAabb`, `circlesOverlap`, `aabbOverlap`, `circleAabbOverlap` (exact at corners), `closestPointOnAabb` and segment `raycastAabb` / `raycastCircle`. No shape objects, no allocation.
- **`CollisionWorld`** — register entities as points, circles or AABBs (`setPoint`/`setCircle`/`setAabb`), move them (`translate`), remove them, then query: `queryPoint`, `queryCircle`, `queryAabb` and `forEachOverlap` for all pairs.
- **Provable broad-phase** — every query widens the radius by `queryCircumradius + maxEntityCircumradius`, which contains every shape that could touch the query; candidates are then confirmed with exact narrow-phase tests. Far-away centers of big shapes never fall through.
- **Zero-GC queries** — results are the spatial hash's reused `QueryResult`, already compacted in place: non-matching candidates are filtered out of the same buffer.
- **Float64 fidelity** — your coordinates are stored as-is; only the spatial hash's internal centers use float32 (with a small broad-phase slack to compensate).
- **Zero dependencies except `typed-spatial-hash`**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/collision-query
```

## Usage

```typescript
import { CollisionWorld } from '@engineweb/collision-query'

const world = new CollisionWorld({ cellSize: 32, capacity: 512 })

world.setCircle(playerId, playerX, playerY, 12)
world.setAabb(wallId, 0, 0, 64, 8)
world.setPoint(pickupId, 40, 12)

// Who does the player touch right now?
const hits = world.queryCircle(playerX, playerY, 12)
for (let i = 0; i < hits.count; i++) touch(hits.ids[i])

// Every overlapping pair in the world, once each
world.forEachOverlap((a, b) => resolvePair(a, b))

// Move things around
world.translate(playerId, vx * dt, vy * dt)
world.remove(pickupId)
```

### Standalone narrow phase

```typescript
import { circleAabbOverlap, raycastAabb } from '@engineweb/collision-query'

// Hitscan against a wall
const t = raycastAabb(gunX, gunY, dirX, dirY, wall.minX, wall.minY, wall.maxX, wall.maxY, maxRange)
if (t >= 0) spawnImpact(gunX + dirX * t, gunY + dirY * t)

// Exact corner test for a projectile near a crate
circleAabbOverlap(bulletX, bulletY, bulletRadius, crate.minX, crate.minY, crate.maxX, crate.maxY)
```

## API

### `new CollisionWorld(options)`

| Option     | Description                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------- |
| `cellSize` | Uniform cell edge in world units. Must be `> 0`. Pick roughly the diameter of a typical entity. |
| `capacity` | Maximum entity count, positive integer. Ids must satisfy `0 <= id < capacity`.                 |

Throws `RangeError` for invalid sizing (delegated to `typed-spatial-hash`).

### Entities

| Method                                              | Description                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `setPoint(id, x, y)`                                | Register (or replace) a point.                                                             |
| `setCircle(id, x, y, radius)`                       | Register (or replace) a circle. `radius >= 0`.                                              |
| `setAabb(id, minX, minY, maxX, maxY)`               | Register (or replace) an AABB. Requires `minX <= maxX`, `minY <= maxY`.                     |
| `translate(id, dx, dy)`                             | Shift an entity, keeping size and kind. Throws for unknown ids.                            |
| `remove(id)` / `has(id)` / `clear()`                | Lifecycle. `remove` is a no-op for missing ids; `has`/`remove` throw on out-of-range ids.  |
| `getBounds(id, out?)`                               | Copy the entity's bounds; without `out` a shared scratch object is returned.               |
| `size` / `capacity`                                 | Live entities and id space.                                                                |

### Queries

All three queries return the **reused** `QueryResult` (`{ ids: Uint32Array, count: number }`) with non-matching candidates already compacted out — valid until the next query, exactly like `typed-spatial-hash`.

| Method                                     | Description                                                       |
| ------------------------------------------ | ----------------------------------------------------------------- |
| `queryPoint(x, y)`                         | Entities containing the point.                                     |
| `queryCircle(x, y, radius)`                | Entities overlapping or touching the circle.                      |
| `queryAabb(minX, minY, maxX, maxY)`        | Entities overlapping or touching the AABB.                        |
| `forEachOverlap(callback)`                 | Every overlapping pair exactly once, with `a < b`. Returns the pair count. Do not call query methods from inside the callback. |
| `overlaps(idA, idB)`                       | Exact narrow-phase test between two stored entities.              |

```typescript
interface QueryResult {
  ids: Uint32Array // reused across queries — copy out if you keep it
  count: number
}
```

### Narrow-phase functions

```typescript
pointInCircle(px, py, cx, cy, radius)
pointInAabb(px, py, minX, minY, maxX, maxY)
circlesOverlap(x1, y1, r1, x2, y2, r2)
aabbOverlap(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2)
circleAabbOverlap(cx, cy, radius, minX, minY, maxX, maxY)
closestPointOnAabb(px, py, minX, minY, maxX, maxY, out?) // push-out helper
raycastAabb(ox, oy, dx, dy, minX, minY, maxX, maxY, maxDistance?) // t or -1
raycastCircle(ox, oy, dx, dy, cx, cy, radius, maxDistance?) // t or -1
```

All overlap tests treat **touching as overlapping** (`<=`). Raycasts return the smallest `t >= 0` along `origin + direction * t`; an origin already inside returns `0`, a miss returns `-1`. Normalize the direction if you want `t` to be a distance.

## Notes

- **Why not another grid?** `typed-spatial-hash` already provides a zero-GC uniform hash with deduplicated radius queries. This package stores shapes, widens queries safely and filters candidates — it never re-implements partitioning.
- **Broad-phase safety is proven, not heuristic.** Any shape overlapping the query has its center within `queryCircumradius + entityCircumradius` of the query center (a point in both shapes bounds the center distance by the two circumradii). Queries use exactly that radius — so candidates are never missed, only filtered.
- **`forEachOverlap` walks ascending ids** and skips `other <= id`, so each pair is reported once with `a < b`. Its per-entity query reuses the hash's single buffer — do not nest world queries inside the callback.
- **Results are borrowed.** `ids` belongs to the world until the next query; copy it (`ids.slice(0, count)`) if you need it later.
- **Zero-GC scope.** `set*`, `translate`, `remove` and all queries allocate nothing after construction; `getBounds` allocates only when you omit `out`.
- **Circles are stored as bounds.** Center and radius are derived from the box (`center = (min + max) / 2`, `radius = (max - min) / 2`), which can differ by an ulp from the values you passed — irrelevant for overlap decisions, but do not use `getBounds` to read back exact circle parameters.
