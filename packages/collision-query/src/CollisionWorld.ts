import { TypedSpatialHash } from '@engineweb/typed-spatial-hash'
import type { QueryResult } from '@engineweb/typed-spatial-hash'
import {
  aabbOverlap,
  circleAabbOverlap,
  circlesOverlap,
  pointInAabb,
  pointInCircle,
} from './narrow.js'
import type { Bounds, CollisionWorldOptions } from './types.js'

const KIND_NONE = 0
const KIND_POINT = 1
const KIND_CIRCLE = 2
const KIND_AABB = 3

/**
 * Broad-phase collision world: entities stored as points, circles or AABBs,
 * indexed by a {@link TypedSpatialHash} (the only partitioning structure —
 * this package adds no grid of its own), with narrow-phase filtering on top.
 *
 * Everything is preallocated typed arrays. Queries return the spatial hash's
 * reused {@link QueryResult} with non-matching candidates already compacted
 * out in place, so a query allocates nothing and — like the hash itself — the
 * result is valid only until the next query.
 *
 * Correctness invariant: every query widens the broad-phase radius by
 * `queryCircumradius + maxEntityCircumradius` (plus a small float32 storage
 * slack), which provably contains every shape that could touch the query.
 * Candidates are then confirmed with exact narrow-phase tests.
 *
 * @example
 * ```typescript
 * const world = new CollisionWorld({ cellSize: 32, capacity: 512 })
 *
 * world.setCircle(playerId, playerX, playerY, 12)
 * world.setAabb(wallId, 0, 0, 64, 8)
 *
 * const hits = world.queryCircle(playerX, playerY, 12)
 * for (let i = 0; i < hits.count; i++) touch(hits.ids[i])
 *
 * world.forEachOverlap((a, b) => resolvePair(a, b))
 * ```
 */
export class CollisionWorld {
  readonly capacity: number

  readonly #hash: TypedSpatialHash
  readonly #kind: Uint8Array
  readonly #minX: Float64Array
  readonly #minY: Float64Array
  readonly #maxX: Float64Array
  readonly #maxY: Float64Array
  readonly #circum: Float64Array
  #maxCircum = 0
  #maxAbsCenter = 0
  #scratch: Bounds | null = null

  /**
   * @param options Grid sizing; see {@link CollisionWorldOptions}.
   * @throws RangeError when `cellSize`/`capacity` are invalid.
   */
  constructor(options: CollisionWorldOptions) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('CollisionWorld expects { cellSize, capacity }')
    }
    this.#hash = new TypedSpatialHash(options)
    this.capacity = this.#hash.capacity
    this.#kind = new Uint8Array(this.capacity)
    this.#minX = new Float64Array(this.capacity)
    this.#minY = new Float64Array(this.capacity)
    this.#maxX = new Float64Array(this.capacity)
    this.#maxY = new Float64Array(this.capacity)
    this.#circum = new Float64Array(this.capacity)
  }

  /** Number of live entities. */
  get size(): number {
    return this.#hash.size
  }

  /**
   * Register (or replace) a point entity at `(x, y)`.
   * @throws RangeError on invalid ids or non-finite coordinates.
   */
  setPoint(id: number, x: number, y: number): void {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    this.#set(id, KIND_POINT, x, y, x, y)
  }

  /**
   * Register (or replace) a circle entity.
   * @throws RangeError on invalid ids, non-finite values or negative radius.
   */
  setCircle(id: number, x: number, y: number, radius: number): void {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    if (!Number.isFinite(radius) || radius < 0) {
      throw new RangeError('radius must be a finite number >= 0')
    }
    this.#set(id, KIND_CIRCLE, x - radius, y - radius, x + radius, y + radius)
  }

  /**
   * Register (or replace) an AABB entity.
   * @throws RangeError on invalid ids, non-finite values or inverted bounds.
   */
  setAabb(id: number, minX: number, minY: number, maxX: number, maxY: number): void {
    assertFinite(minX, 'minX')
    assertFinite(minY, 'minY')
    assertFinite(maxX, 'maxX')
    assertFinite(maxY, 'maxY')
    if (minX > maxX || minY > maxY) {
      throw new RangeError('AABB requires minX <= maxX and minY <= maxY')
    }
    this.#set(id, KIND_AABB, minX, minY, maxX, maxY)
  }

  /**
   * Shift an entity by `(dx, dy)`, keeping its size and kind.
   * @throws RangeError when the id is unknown or the delta is non-finite.
   */
  translate(id: number, dx: number, dy: number): void {
    this.#assertAlive(id)
    assertFinite(dx, 'dx')
    assertFinite(dy, 'dy')
    this.#minX[id] += dx
    this.#minY[id] += dy
    this.#maxX[id] += dx
    this.#maxY[id] += dy
    const centerX = (this.#minX[id] + this.#maxX[id]) / 2
    const centerY = (this.#minY[id] + this.#maxY[id]) / 2
    this.#trackCenter(centerX, centerY)
    this.#hash.insert(id, centerX, centerY)
  }

  /**
   * Remove an entity. No-op when the id is not stored.
   * @throws RangeError on out-of-range ids.
   */
  remove(id: number): void {
    this.#hash.remove(id) // validates the id
    if (this.#kind[id] === KIND_NONE) return
    const wasMax = this.#circum[id] === this.#maxCircum
    this.#kind[id] = KIND_NONE
    if (wasMax) this.#recomputeMaxCircum()
  }

  /** Whether the id is currently stored. @throws RangeError on out-of-range ids. */
  has(id: number): boolean {
    return this.#hash.has(id)
  }

  /** Remove every entity. Allocates nothing. */
  clear(): void {
    this.#hash.clear()
    this.#kind.fill(KIND_NONE)
    this.#maxCircum = 0
    this.#maxAbsCenter = 0
  }

  /**
   * All entities containing the point `(x, y)`.
   * @returns The reused, narrow-phase-filtered {@link QueryResult}.
   * @throws RangeError on non-finite coordinates.
   */
  queryPoint(x: number, y: number): QueryResult {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    const result = this.#hash.queryRadius(x, y, this.#maxCircum + this.#slack())
    let write = 0
    for (let read = 0; read < result.count; read++) {
      const id = result.ids[read]
      if (this.#containsPoint(id, x, y)) result.ids[write++] = id
    }
    result.count = write
    return result
  }

  /**
   * All entities whose shape overlaps or touches the circle.
   * @returns The reused, narrow-phase-filtered {@link QueryResult}.
   * @throws RangeError on non-finite values or a negative radius.
   */
  queryCircle(x: number, y: number, radius: number): QueryResult {
    assertFinite(x, 'x')
    assertFinite(y, 'y')
    if (!Number.isFinite(radius) || radius < 0) {
      throw new RangeError('radius must be a finite number >= 0')
    }
    const result = this.#hash.queryRadius(x, y, radius + this.#maxCircum + this.#slack())
    let write = 0
    for (let read = 0; read < result.count; read++) {
      const id = result.ids[read]
      if (this.#queryCircleHits(id, x, y, radius)) result.ids[write++] = id
    }
    result.count = write
    return result
  }

  /**
   * All entities whose shape overlaps or touches the AABB.
   * @returns The reused, narrow-phase-filtered {@link QueryResult}.
   * @throws RangeError on non-finite values or inverted bounds.
   */
  queryAabb(minX: number, minY: number, maxX: number, maxY: number): QueryResult {
    assertFinite(minX, 'minX')
    assertFinite(minY, 'minY')
    assertFinite(maxX, 'maxX')
    assertFinite(maxY, 'maxY')
    if (minX > maxX || minY > maxY) {
      throw new RangeError('AABB requires minX <= maxX and minY <= maxY')
    }
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    const circum = Math.hypot(maxX - minX, maxY - minY) / 2
    const result = this.#hash.queryRadius(
      centerX,
      centerY,
      circum + this.#maxCircum + this.#slack(),
    )
    let write = 0
    for (let read = 0; read < result.count; read++) {
      const id = result.ids[read]
      if (this.#queryAabbHits(id, minX, minY, maxX, maxY)) result.ids[write++] = id
    }
    result.count = write
    return result
  }

  /**
   * Exact overlap test between two stored entities (narrow phase only).
   * An entity overlaps itself.
   * @throws RangeError when either id is not stored.
   */
  overlaps(idA: number, idB: number): boolean {
    this.#assertAlive(idA)
    this.#assertAlive(idB)
    if (idA === idB) return true
    return this.#pairOverlaps(idA, idB)
  }

  /**
   * Visit every overlapping pair exactly once, in ascending id order
   * (`a < b`). Uses the hash's reused query buffer internally — do not call
   * the query methods from inside the callback.
   *
   * @returns The number of pairs reported.
   * @throws TypeError when `callback` is not a function.
   */
  forEachOverlap(callback: (idA: number, idB: number) => void): number {
    if (typeof callback !== 'function') {
      throw new TypeError('forEachOverlap requires a callback function')
    }
    const slack = this.#slack()
    let pairs = 0
    for (let id = 0; id < this.capacity; id++) {
      if (this.#kind[id] === KIND_NONE) continue
      const centerX = (this.#minX[id] + this.#maxX[id]) / 2
      const centerY = (this.#minY[id] + this.#maxY[id]) / 2
      const result = this.#hash.queryRadius(
        centerX,
        centerY,
        this.#circum[id] + this.#maxCircum + slack,
      )
      for (let i = 0; i < result.count; i++) {
        const other = result.ids[i]
        if (other <= id) continue // self, and pairs already reported
        if (this.#pairOverlaps(id, other)) {
          callback(id, other)
          pairs++
        }
      }
    }
    return pairs
  }

  /**
   * Copy the entity's bounds into `out` (a shared scratch object when
   * omitted — do not hold onto it across calls).
   * @throws RangeError when the id is not stored.
   */
  getBounds(id: number, out?: Bounds): Bounds {
    this.#assertAlive(id)
    const target = out ?? (this.#scratch ??= { minX: 0, minY: 0, maxX: 0, maxY: 0 })
    target.minX = this.#minX[id]
    target.minY = this.#minY[id]
    target.maxX = this.#maxX[id]
    target.maxY = this.#maxY[id]
    return target
  }

  #set(id: number, kind: number, minX: number, minY: number, maxX: number, maxY: number): void {
    if (!Number.isInteger(id) || id < 0 || id >= this.capacity) {
      throw new RangeError('invalid entity id or position')
    }
    const previous = this.#kind[id]
    const previousCircum = previous === KIND_NONE ? 0 : this.#circum[id]
    const wasMax = previous !== KIND_NONE && previousCircum === this.#maxCircum

    const circum = Math.hypot(maxX - minX, maxY - minY) / 2
    this.#minX[id] = minX
    this.#minY[id] = minY
    this.#maxX[id] = maxX
    this.#maxY[id] = maxY
    this.#circum[id] = circum
    this.#kind[id] = kind

    if (circum > this.#maxCircum) this.#maxCircum = circum
    else if (wasMax && circum < previousCircum) this.#recomputeMaxCircum()

    this.#trackCenter((minX + maxX) / 2, (minY + maxY) / 2)
    this.#hash.insert(id, (minX + maxX) / 2, (minY + maxY) / 2)
  }

  #trackCenter(x: number, y: number): void {
    const magnitude = Math.max(Math.abs(x), Math.abs(y))
    if (magnitude > this.#maxAbsCenter) this.#maxAbsCenter = magnitude
  }

  /**
   * Slack for the spatial hash's float32 positions: a stored center can
   * drift by ~2^-24 of its magnitude, which could otherwise drop a boundary
   * candidate from the broad phase.
   */
  #slack(): number {
    return 1e-6 * (1 + this.#maxAbsCenter)
  }

  #recomputeMaxCircum(): void {
    let max = 0
    for (let id = 0; id < this.capacity; id++) {
      if (this.#kind[id] !== KIND_NONE && this.#circum[id] > max) max = this.#circum[id]
    }
    this.#maxCircum = max
  }

  #assertAlive(id: number): void {
    if (!Number.isInteger(id) || id < 0 || id >= this.capacity) {
      throw new RangeError('invalid entity id or position')
    }
    if (this.#kind[id] === KIND_NONE) throw new RangeError(`unknown entity id: ${id}`)
  }

  #containsPoint(id: number, x: number, y: number): boolean {
    switch (this.#kind[id]) {
      case KIND_POINT:
        return this.#minX[id] === x && this.#minY[id] === y
      case KIND_CIRCLE:
        return pointInCircle(
          x,
          y,
          (this.#minX[id] + this.#maxX[id]) / 2,
          (this.#minY[id] + this.#maxY[id]) / 2,
          (this.#maxX[id] - this.#minX[id]) / 2,
        )
      default:
        return pointInAabb(x, y, this.#minX[id], this.#minY[id], this.#maxX[id], this.#maxY[id])
    }
  }

  #queryCircleHits(id: number, x: number, y: number, radius: number): boolean {
    switch (this.#kind[id]) {
      case KIND_POINT:
        return pointInCircle(x, y, this.#minX[id], this.#minY[id], radius)
      case KIND_CIRCLE:
        return circlesOverlap(
          x,
          y,
          radius,
          (this.#minX[id] + this.#maxX[id]) / 2,
          (this.#minY[id] + this.#maxY[id]) / 2,
          (this.#maxX[id] - this.#minX[id]) / 2,
        )
      default:
        return circleAabbOverlap(
          x,
          y,
          radius,
          this.#minX[id],
          this.#minY[id],
          this.#maxX[id],
          this.#maxY[id],
        )
    }
  }

  #queryAabbHits(id: number, minX: number, minY: number, maxX: number, maxY: number): boolean {
    switch (this.#kind[id]) {
      case KIND_POINT:
        return pointInAabb(this.#minX[id], this.#minY[id], minX, minY, maxX, maxY)
      case KIND_CIRCLE:
        return circleAabbOverlap(
          (this.#minX[id] + this.#maxX[id]) / 2,
          (this.#minY[id] + this.#maxY[id]) / 2,
          (this.#maxX[id] - this.#minX[id]) / 2,
          minX,
          minY,
          maxX,
          maxY,
        )
      default:
        return aabbOverlap(
          minX,
          minY,
          maxX,
          maxY,
          this.#minX[id],
          this.#minY[id],
          this.#maxX[id],
          this.#maxY[id],
        )
    }
  }

  #pairOverlaps(idA: number, idB: number): boolean {
    const kindA = this.#kind[idA]
    const kindB = this.#kind[idB]
    if (kindA === KIND_POINT && kindB === KIND_POINT) {
      return this.#minX[idA] === this.#minX[idB] && this.#minY[idA] === this.#minY[idB]
    }
    if (kindA === KIND_POINT) return this.#containsPoint(idB, this.#minX[idA], this.#minY[idA])
    if (kindB === KIND_POINT) return this.#containsPoint(idA, this.#minX[idB], this.#minY[idB])
    if (kindA === KIND_CIRCLE && kindB === KIND_CIRCLE) {
      return circlesOverlap(
        (this.#minX[idA] + this.#maxX[idA]) / 2,
        (this.#minY[idA] + this.#maxY[idA]) / 2,
        (this.#maxX[idA] - this.#minX[idA]) / 2,
        (this.#minX[idB] + this.#maxX[idB]) / 2,
        (this.#minY[idB] + this.#maxY[idB]) / 2,
        (this.#maxX[idB] - this.#minX[idB]) / 2,
      )
    }
    if (kindA === KIND_CIRCLE) {
      return circleAabbOverlap(
        (this.#minX[idA] + this.#maxX[idA]) / 2,
        (this.#minY[idA] + this.#maxY[idA]) / 2,
        (this.#maxX[idA] - this.#minX[idA]) / 2,
        this.#minX[idB],
        this.#minY[idB],
        this.#maxX[idB],
        this.#maxY[idB],
      )
    }
    if (kindB === KIND_CIRCLE) {
      return circleAabbOverlap(
        (this.#minX[idB] + this.#maxX[idB]) / 2,
        (this.#minY[idB] + this.#maxY[idB]) / 2,
        (this.#maxX[idB] - this.#minX[idB]) / 2,
        this.#minX[idA],
        this.#minY[idA],
        this.#maxX[idA],
        this.#maxY[idA],
      )
    }
    return aabbOverlap(
      this.#minX[idA],
      this.#minY[idA],
      this.#maxX[idA],
      this.#maxY[idA],
      this.#minX[idB],
      this.#minY[idB],
      this.#maxX[idB],
      this.#maxY[idB],
    )
  }
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be a finite number`)
}
