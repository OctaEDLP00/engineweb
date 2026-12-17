import { describe, expect, it } from 'vitest'
import {
  aabbOverlap,
  circleAabbOverlap,
  circlesOverlap,
  closestPointOnAabb,
  CollisionWorld,
  pointInAabb,
  pointInCircle,
  raycastAabb,
  raycastCircle,
} from './index.js'

function makeWorld(capacity = 32): CollisionWorld {
  return new CollisionWorld({ cellSize: 16, capacity })
}

describe('narrow-phase: points and circles', () => {
  it('pointInCircle covers inside, boundary and outside', () => {
    expect(pointInCircle(1, 0, 0, 0, 2)).toBe(true)
    expect(pointInCircle(2, 0, 0, 0, 2)).toBe(true) // tangent
    expect(pointInCircle(2.01, 0, 0, 0, 2)).toBe(false)
    expect(pointInCircle(0, 0, 0, 0, 0)).toBe(true) // degenerate
  })

  it('pointInAabb covers inside, edge and outside', () => {
    expect(pointInAabb(1, 1, 0, 0, 2, 2)).toBe(true)
    expect(pointInAabb(2, 2, 0, 0, 2, 2)).toBe(true) // corner
    expect(pointInAabb(3, 1, 0, 0, 2, 2)).toBe(false)
    expect(pointInAabb(-0.001, 1, 0, 0, 2, 2)).toBe(false)
  })

  it('circlesOverlap handles separation, tangency and containment', () => {
    expect(circlesOverlap(0, 0, 1, 3, 0, 1)).toBe(false)
    expect(circlesOverlap(0, 0, 1, 2, 0, 1)).toBe(true) // tangent
    expect(circlesOverlap(0, 0, 1, 1, 0, 1)).toBe(true) // overlapping
    expect(circlesOverlap(0, 0, 5, 1, 0, 1)).toBe(true) // contained
  })
})

describe('narrow-phase: AABBs', () => {
  it('aabbOverlap covers separation, touching, overlap and containment', () => {
    expect(aabbOverlap(0, 0, 2, 2, 3, 0, 5, 2)).toBe(false)
    expect(aabbOverlap(0, 0, 2, 2, 2, 0, 4, 2)).toBe(true) // shared edge
    expect(aabbOverlap(0, 0, 2, 2, 1, 1, 3, 3)).toBe(true) // corner overlap
    expect(aabbOverlap(0, 0, 4, 4, 1, 1, 2, 2)).toBe(true) // contained
    expect(aabbOverlap(0, 0, 0, 0, 0, 0, 0, 0)).toBe(true) // coincident points
  })

  it('circleAabbOverlap is exact at corners', () => {
    // Box [0..2]x[0..2]; corner at (2, 2).
    expect(circleAabbOverlap(3, 1, 1.5, 0, 0, 2, 2)).toBe(true) // reaches the edge
    expect(circleAabbOverlap(3, 3, 1, 0, 0, 2, 2)).toBe(false) // 1.41 > 1: past the corner
    expect(circleAabbOverlap(3, 3, 1.5, 0, 0, 2, 2)).toBe(true) // 1.41 < 1.5: grabs the corner
    expect(circleAabbOverlap(1, 1, 0.5, 0, 0, 2, 2)).toBe(true) // center inside
    expect(circleAabbOverlap(-3, 1, 2, 0, 0, 2, 2)).toBe(false) // short of the left edge
  })

  it('closestPointOnAabb clamps outside points and returns inside points', () => {
    expect(closestPointOnAabb(5, 5, 0, 0, 2, 4)).toEqual({ x: 2, y: 4 })
    expect(closestPointOnAabb(-1, 2, 0, 0, 2, 4)).toEqual({ x: 0, y: 2 })
    expect(closestPointOnAabb(1, 1, 0, 0, 2, 4)).toEqual({ x: 1, y: 1 })

    const out = { x: 0, y: 0 }
    expect(closestPointOnAabb(5, 5, 0, 0, 2, 4, out)).toBe(out)
    expect(out).toEqual({ x: 2, y: 4 })
  })
})

describe('narrow-phase: raycasts', () => {
  // Box [2..4]x[1..3]
  const box = [2, 1, 4, 3] as const

  it('raycastAabb hits the entry face', () => {
    expect(raycastAabb(0, 2, 1, 0, ...box)).toBe(2)
    expect(raycastAabb(0, 0, 1, 1, ...box)).toBe(2) // diagonal enters at x = 2
    expect(raycastAabb(6, 2, -1, 0, ...box)).toBe(2) // from the right
  })

  it('raycastAabb reports an origin already inside as 0', () => {
    expect(raycastAabb(3, 2, 1, 0, ...box)).toBe(0)
    expect(raycastAabb(3, 2, 0, 0, ...box)).toBe(0) // degenerate direction
  })

  it('raycastAabb misses cleanly', () => {
    expect(raycastAabb(0, 0, 1, 0, ...box)).toBe(-1) // parallel, outside the y range
    expect(raycastAabb(0, 2, 0, 1, ...box)).toBe(-1) // parallel, outside the x range
    expect(raycastAabb(0, 0, 0, 0, ...box)).toBe(-1) // degenerate, outside
    expect(raycastAabb(-1, 2, -1, 0, ...box)).toBe(-1) // pointing away
  })

  it('raycastAabb respects maxDistance', () => {
    expect(raycastAabb(0, 2, 1, 0, ...box, 1)).toBe(-1) // cut off before t = 2
    expect(raycastAabb(0, 2, 1, 0, ...box, 2)).toBe(2) // exactly reaches
    expect(raycastAabb(0, 2, 1, 0, ...box, 0)).toBe(-1) // no room to travel
  })

  it('raycastAabb validates maxDistance', () => {
    expect(() => raycastAabb(0, 0, 1, 0, ...box, -1)).toThrow(RangeError)
    expect(() => raycastAabb(0, 0, 1, 0, ...box, Number.NaN)).toThrow(RangeError)
  })

  it('raycastCircle hits, tangents and misses', () => {
    expect(raycastCircle(0, 0, 1, 0, 5, 0, 1)).toBe(4)
    expect(raycastCircle(0, 5, 1, 0, 5, 0, 5)).toBe(5) // tangent from above
    expect(raycastCircle(0, 0, 0, 1, 5, 0, 1)).toBe(-1) // parallel miss
    expect(raycastCircle(0, 0, -1, 0, 5, 0, 1)).toBe(-1) // pointing away
  })

  it('raycastCircle reports an origin already inside as 0', () => {
    expect(raycastCircle(5, 0, 1, 0, 5, 0, 1)).toBe(0)
    expect(raycastCircle(5, 0, 0, 0, 5, 0, 1)).toBe(0) // degenerate direction
    expect(raycastCircle(50, 50, 0, 0, 5, 0, 1)).toBe(-1) // degenerate, far away
  })

  it('raycastCircle respects maxDistance and validates it', () => {
    expect(raycastCircle(0, 0, 1, 0, 5, 0, 1, 3)).toBe(-1)
    expect(raycastCircle(0, 0, 1, 0, 5, 0, 1, 4)).toBe(4)
    expect(() => raycastCircle(0, 0, 1, 0, 5, 0, 1, -2)).toThrow(RangeError)
    expect(() => raycastCircle(0, 0, 1, 0, 5, 0, 1, Number.NaN)).toThrow(RangeError)
  })
})

describe('CollisionWorld lifecycle', () => {
  it('stores points, circles and AABBs with their bounds', () => {
    const world = makeWorld()
    world.setPoint(0, 5, 6)
    world.setCircle(1, 10, 10, 4)
    world.setAabb(2, 0, 0, 8, 4)

    expect(world.size).toBe(3)
    expect(world.has(0)).toBe(true)
    expect(world.getBounds(0)).toEqual({ minX: 5, minY: 6, maxX: 5, maxY: 6 })
    expect(world.getBounds(1)).toEqual({ minX: 6, minY: 6, maxX: 14, maxY: 14 })
    expect(world.getBounds(2)).toEqual({ minX: 0, minY: 0, maxX: 8, maxY: 4 })
  })

  it('replaces an entity in place without growing the world', () => {
    const world = makeWorld()
    world.setCircle(0, 10, 10, 4)
    world.setCircle(0, 20, 20, 2)
    expect(world.size).toBe(1)
    expect(world.getBounds(0)).toEqual({ minX: 18, minY: 18, maxX: 22, maxY: 22 })
  })

  it('translate shifts bounds and moves the entity in the index', () => {
    const world = makeWorld()
    world.setCircle(0, 10, 10, 4)
    world.translate(0, 5, -3)
    expect(world.getBounds(0)).toEqual({ minX: 11, minY: 3, maxX: 19, maxY: 11 })
    expect(world.queryCircle(15, 7, 1).count).toBe(1)

    world.setAabb(1, 0, 0, 4, 4)
    world.translate(1, -10, 0)
    expect(world.getBounds(1)).toEqual({ minX: -10, minY: 0, maxX: -6, maxY: 4 })
  })

  it('remove and clear drop entities', () => {
    const world = makeWorld()
    world.setPoint(0, 1, 1)
    world.setPoint(1, 2, 2)
    world.remove(0)
    expect(world.has(0)).toBe(false)
    expect(world.size).toBe(1)
    world.remove(0) // idempotent
    expect(world.size).toBe(1)

    world.clear()
    expect(world.size).toBe(0)
    expect(world.has(1)).toBe(false)
    expect(world.queryPoint(2, 2).count).toBe(0)
  })

  it('validates constructor options and ids', () => {
    expect(() => new CollisionWorld(1 as never)).toThrow(TypeError)
    expect(() => new CollisionWorld({ cellSize: 0, capacity: 8 })).toThrow(RangeError)
    expect(() => new CollisionWorld({ cellSize: 16, capacity: 1.5 })).toThrow(RangeError)
  })

  it('validates entity arguments', () => {
    const world = makeWorld()
    expect(() => world.setPoint(-1, 0, 0)).toThrow(RangeError)
    expect(() => world.setPoint(32, 0, 0)).toThrow(RangeError) // capacity is 32
    expect(() => world.setPoint(0, Number.NaN, 0)).toThrow(RangeError)
    expect(() => world.setCircle(0, 0, 0, -1)).toThrow(RangeError)
    expect(() => world.setCircle(0, 0, 0, Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => world.setAabb(0, 5, 0, 1, 4)).toThrow(RangeError)
    expect(() => world.setAabb(0, 0, 0, Number.NaN, 4)).toThrow(RangeError)
    expect(() => world.translate(99, 1, 1)).toThrow(RangeError)
    expect(() => world.getBounds(99)).toThrow(RangeError)
    expect(() => world.overlaps(0, 99)).toThrow(RangeError)
    expect(() => world.forEachOverlap(null as never)).toThrow(TypeError)
  })
})

describe('CollisionWorld queries', () => {
  function fixture(): CollisionWorld {
    const world = makeWorld()
    world.setPoint(0, 0, 0)
    world.setCircle(1, 10, 0, 5)
    world.setAabb(2, 12, -2, 16, 2)
    world.setCircle(3, 100, 100, 5) // far away
    return world
  }

  it('queryPoint finds points, circle interiors and boxes', () => {
    const world = fixture()
    const origin = world.queryPoint(0, 0)
    expect([...origin.ids.slice(0, origin.count)]).toEqual([0])
    expect(world.queryPoint(13, 0).count).toBe(2) // inside circle 1 and the AABB
    expect(world.queryPoint(10, 0).count).toBe(1) // inside circle 1 only
    expect(world.queryPoint(50, 50).count).toBe(0)
  })

  it('queryCircle confirms overlaps with the narrow phase', () => {
    const world = fixture()
    const hits = world.queryCircle(10, 0, 5)
    expect(hits.count).toBe(2) // itself (1) and the box (2); point and far circle filtered
    expect([...hits.ids.slice(0, 2)].sort()).toEqual([1, 2])

    const wide = world.queryCircle(0, 0, 12)
    expect(wide.count).toBe(3) // point 0, circle 1, box 2 (tangent at x = 12)
    expect(world.queryCircle(50, 50, 5).count).toBe(0)
  })

  it('queryAabb finds boxes, circles and points', () => {
    const world = fixture()
    const hits = world.queryAabb(11, -3, 17, 3)
    expect(hits.count).toBe(2) // circle 1 (reaches x = 15) and box 2
    expect(world.queryAabb(-1, -1, 1, 1).count).toBe(1) // point 0
    expect(world.queryAabb(99, 99, 101, 101).count).toBe(1) // far circle 3
    expect(world.queryAabb(40, 40, 60, 60).count).toBe(0)
  })

  it('broad phase expands by the biggest entity so far-away centers still hit', () => {
    const world = new CollisionWorld({ cellSize: 64, capacity: 4 })
    world.setCircle(0, 0, 0, 100)
    // Query center is 150 away — outside the query radius, but the shapes overlap.
    expect(world.queryCircle(150, 0, 60).count).toBe(1)
    expect(world.queryAabb(90, -10, 110, 10).count).toBe(1)
    // And shapes that genuinely do not touch stay out.
    expect(world.queryCircle(250, 0, 40).count).toBe(0)
  })

  it('reuses one result buffer across queries and compacts in place', () => {
    const world = fixture()
    const first = world.queryPoint(0, 0)
    expect(first.count).toBe(1)
    const second = world.queryCircle(10, 0, 5)
    expect(second).toBe(first) // same shared object
    expect(second.count).toBe(2) // filtered down from the raw candidates
  })

  it('keeps exact float64 coordinates (no f32 rounding on the way in)', () => {
    const world = makeWorld()
    world.setPoint(0, 0.1, 0.2)
    world.setCircle(1, 0.1, 0.2, 0.3)
    expect(world.queryPoint(0.1, 0.2).count).toBe(2)
    expect(world.queryCircle(0.1, 0.2, 0.0001).count).toBe(2)
    expect(world.getBounds(0)).toEqual({ minX: 0.1, minY: 0.2, maxX: 0.1, maxY: 0.2 })
  })

  it('returns empty results on an empty world', () => {
    const world = makeWorld()
    expect(world.queryPoint(0, 0).count).toBe(0)
    expect(world.queryCircle(0, 0, 10).count).toBe(0)
    expect(world.queryAabb(0, 0, 1, 1).count).toBe(0)
  })

  it('validates query arguments', () => {
    const world = fixture()
    expect(() => world.queryPoint(Number.NaN, 0)).toThrow(RangeError)
    expect(() => world.queryCircle(0, 0, -1)).toThrow(RangeError)
    expect(() => world.queryCircle(0, 0, Number.NaN)).toThrow(RangeError)
    expect(() => world.queryAabb(5, 0, 1, 1)).toThrow(RangeError)
    expect(() => world.queryAabb(0, 0, Number.NaN, 1)).toThrow(RangeError)
  })
})

describe('CollisionWorld pair detection', () => {
  it('reports each overlapping pair exactly once with a < b', () => {
    const world = makeWorld()
    world.setCircle(0, 0, 0, 10)
    world.setCircle(1, 5, 0, 10)
    world.setCircle(2, 10, 0, 10)
    world.setAabb(3, 4, -4, 6, 4)
    world.setCircle(4, 100, 100, 10) // isolated

    const pairs: Array<string> = []
    const count = world.forEachOverlap((a, b) => {
      expect(a).toBeLessThan(b)
      pairs.push(`${a}-${b}`)
    })

    expect(count).toBe(6)
    expect(new Set(pairs).size).toBe(6)
    expect([...pairs].sort()).toEqual(['0-1', '0-2', '0-3', '1-2', '1-3', '2-3'])
  })

  it('returns 0 pairs for an empty or non-overlapping world', () => {
    const empty = makeWorld()
    expect(empty.forEachOverlap(() => {})).toBe(0)

    const world = makeWorld()
    world.setCircle(0, 0, 0, 1)
    world.setCircle(1, 50, 0, 1)
    expect(world.forEachOverlap(() => {})).toBe(0)
  })

  it('detects coincident points as pairs but not near misses', () => {
    const world = makeWorld()
    world.setPoint(0, 5, 5)
    world.setPoint(1, 5, 5)
    world.setPoint(2, 5.001, 5)
    expect(world.forEachOverlap(() => {})).toBe(1)
  })

  it('sees pairs appear after translate', () => {
    const world = makeWorld()
    world.setCircle(0, 0, 0, 2)
    world.setCircle(1, 10, 0, 2)
    expect(world.forEachOverlap(() => {})).toBe(0)

    world.translate(1, -6, 0) // now at (4, 0): 4 <= 2 + 2 → tangent
    expect(world.forEachOverlap(() => {})).toBe(1)
    expect(world.overlaps(0, 1)).toBe(true)
    expect(world.overlaps(1, 0)).toBe(true)
  })

  it('overlaps() handles self, symmetry and non-overlaps', () => {
    const world = makeWorld()
    world.setCircle(0, 0, 0, 2)
    world.setCircle(1, 3, 0, 2)
    world.setCircle(2, 100, 0, 2)

    expect(world.overlaps(0, 0)).toBe(true)
    expect(world.overlaps(0, 1)).toBe(true)
    expect(world.overlaps(1, 0)).toBe(true)
    expect(world.overlaps(0, 2)).toBe(false)
  })

  it('mixed-shape pairs: point, circle and AABB combinations', () => {
    const world = makeWorld()
    world.setPoint(0, 5, 5)
    world.setPoint(1, 20, 20)
    world.setCircle(2, 5, 5, 3) // contains point 0
    world.setAabb(3, 4, 4, 6, 6) // contains point 0, touches circle 2

    const pairs: Array<string> = []
    world.forEachOverlap((a, b) => pairs.push(`${a}-${b}`))
    expect([...pairs].sort()).toEqual(['0-2', '0-3', '2-3'])
  })

  it('getBounds returns a reusable scratch unless out is provided', () => {
    const world = makeWorld()
    world.setCircle(0, 0, 0, 2)
    world.setCircle(1, 10, 0, 2)

    const shared = world.getBounds(0)
    expect(shared).toEqual({ minX: -2, minY: -2, maxX: 2, maxY: 2 })
    const other = world.getBounds(1)
    expect(other).toBe(shared) // same scratch object

    const owned = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
    expect(world.getBounds(1, owned)).toBe(owned)
    expect(owned).toEqual({ minX: 8, minY: -2, maxX: 12, maxY: 2 })
  })
})
