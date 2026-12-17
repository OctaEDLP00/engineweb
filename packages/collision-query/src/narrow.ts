/**
 * Narrow-phase collision tests on raw primitives — no shape objects, no
 * allocation, no rounding on the way in. Touching counts as overlapping:
 * every test uses `<=`, so edge and tangent contacts report `true`.
 *
 * The world's broad-phase ({@link CollisionWorld}) calls these under the
 * hood, but they are exported so you can reuse them standalone: sweep tests,
 * trigger volumes, cursor picking.
 */

/** Whether the point `(px, py)` lies inside or on the circle. */
export function pointInCircle(
  px: number,
  py: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = px - cx
  const dy = py - cy
  return dx * dx + dy * dy <= radius * radius
}

/** Whether the point `(px, py)` lies inside or on the AABB. */
export function pointInAabb(
  px: number,
  py: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  return px >= minX && px <= maxX && py >= minY && py <= maxY
}

/** Whether two circles overlap or touch. */
export function circlesOverlap(
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number,
): boolean {
  const radius = r1 + r2
  const dx = x2 - x1
  const dy = y2 - y1
  return dx * dx + dy * dy <= radius * radius
}

/** Whether two AABBs overlap or touch. */
export function aabbOverlap(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number,
): boolean {
  return ax1 <= bx2 && ax2 >= bx1 && ay1 <= by2 && ay2 >= by1
}

/**
 * Whether a circle overlaps or touches an AABB. Implemented as the distance
 * from the circle center to the closest point on the box, so corner cases
 * are exact (a circle that merely reaches past a corner does not overlap).
 */
export function circleAabbOverlap(
  cx: number,
  cy: number,
  radius: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): boolean {
  const nearestX =
    cx < minX ? minX
    : cx > maxX ? maxX
    : cx
  const nearestY =
    cy < minY ? minY
    : cy > maxY ? maxY
    : cy
  const dx = cx - nearestX
  const dy = cy - nearestY
  return dx * dx + dy * dy <= radius * radius
}

/**
 * Closest point on (or inside) the AABB to `(px, py)`. Points inside the box
 * return themselves — the classic "push-out" helper for resolution.
 *
 * @param out Reused output object; a fresh `{ x, y }` is allocated without it.
 */
export function closestPointOnAabb(
  px: number,
  py: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  out?: { x: number; y: number },
): { x: number; y: number } {
  const x =
    px < minX ? minX
    : px > maxX ? maxX
    : px
  const y =
    py < minY ? minY
    : py > maxY ? maxY
    : py
  if (out !== undefined) {
    out.x = x
    out.y = y
    return out
  }
  return { x, y }
}

/**
 * Cast a segment `origin + direction * t` against an AABB.
 *
 * @param dx Direction X — normalize it if you want `t` to be a distance.
 * @param maxDistance Upper bound for `t`; must be `>= 0`. Defaults to `Infinity`.
 * @returns The smallest `t >= 0` that hits (at most `maxDistance`), or `-1`
 *   when the ray misses. An origin already inside the box returns `0`.
 * @throws RangeError when `maxDistance` is negative or NaN.
 */
export function raycastAabb(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  maxDistance: number = Number.POSITIVE_INFINITY,
): number {
  if (maxDistance < 0 || Number.isNaN(maxDistance)) {
    throw new RangeError('maxDistance must be >= 0')
  }
  if (dx === 0 && dy === 0) {
    return pointInAabb(ox, oy, minX, minY, maxX, maxY) ? 0 : -1
  }

  let tMin = 0
  let tMax = maxDistance

  // X slab
  if (dx === 0) {
    if (ox < minX || ox > maxX) return -1
  } else {
    const inverse = 1 / dx
    let t1 = (minX - ox) * inverse
    let t2 = (maxX - ox) * inverse
    if (t1 > t2) {
      const swap = t1
      t1 = t2
      t2 = swap
    }
    if (t1 > tMin) tMin = t1
    if (t2 < tMax) tMax = t2
    if (tMin > tMax) return -1
  }

  // Y slab
  if (dy === 0) {
    if (oy < minY || oy > maxY) return -1
  } else {
    const inverse = 1 / dy
    let t1 = (minY - oy) * inverse
    let t2 = (maxY - oy) * inverse
    if (t1 > t2) {
      const swap = t1
      t1 = t2
      t2 = swap
    }
    if (t1 > tMin) tMin = t1
    if (t2 < tMax) tMax = t2
    if (tMin > tMax) return -1
  }

  return tMin
}

/**
 * Cast a segment `origin + direction * t` against a circle.
 *
 * @param dx Direction X — normalize it if you want `t` to be a distance.
 * @param maxDistance Upper bound for `t`; must be `>= 0`. Defaults to `Infinity`.
 * @returns The smallest `t >= 0` that hits (at most `maxDistance`), or `-1`
 *   when the ray misses. An origin already inside the circle returns `0`.
 * @throws RangeError when `maxDistance` is negative or NaN.
 */
export function raycastCircle(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  radius: number,
  maxDistance: number = Number.POSITIVE_INFINITY,
): number {
  if (maxDistance < 0 || Number.isNaN(maxDistance)) {
    throw new RangeError('maxDistance must be >= 0')
  }
  const relativeX = ox - cx
  const relativeY = oy - cy
  const a = dx * dx + dy * dy
  if (a === 0) {
    // Degenerate ray: only a hit if the origin is already inside.
    return pointInCircle(ox, oy, cx, cy, radius) ? 0 : -1
  }
  const c = relativeX * relativeX + relativeY * relativeY - radius * radius
  if (c <= 0) return 0 // origin inside (or on) the circle

  const b = 2 * (relativeX * dx + relativeY * dy)
  const discriminant = b * b - 4 * a * c
  if (discriminant < 0) return -1
  const root = Math.sqrt(discriminant)
  const near = (-b - root) / (2 * a)
  // The origin is outside, so both roots share a sign: a negative near root
  // means the circle sits behind the ray.
  if (near < 0 || near > maxDistance) return -1
  return near
}
