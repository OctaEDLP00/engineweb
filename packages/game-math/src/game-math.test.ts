import { describe, expect, it } from 'vitest'
import {
  add2,
  add3,
  angle2,
  angleDelta,
  angleToVector,
  applyEase,
  approxEqual,
  catmullRom,
  catmullRomPoint,
  clamp,
  cross2,
  cross3,
  cubicBezier,
  cubicBezierPoint,
  distance2,
  distance3,
  distanceSq2,
  damp,
  dot2,
  dot3,
  ease,
  fromAngle2,
  inverseLerp,
  length2,
  length3,
  lengthSq2,
  lengthSq3,
  lerp,
  lerp2,
  lerp3,
  lerpAngle,
  limit2,
  moveTowards,
  moveTowardsAngle,
  mul2,
  negate2,
  normalize2,
  normalize3,
  normalizeAngle,
  perp2,
  remap,
  rotate2,
  samplePolyline,
  scale2,
  scale3,
  setLength2,
  smootherstep,
  smoothstep,
  sub2,
  sub3,
  toDegrees,
  toRadians,
  vec2,
  vec3,
  wrap,
} from './index.js'

describe('scalar helpers', () => {
  it('clamp keeps values inside the range', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
    expect(() => clamp(1, 5, 0)).toThrow(RangeError)
  })

  it('lerp interpolates and extrapolates', () => {
    expect(lerp(0, 10, 0.5)).toBe(5)
    expect(lerp(0, 10, 0)).toBe(0)
    expect(lerp(0, 10, 1)).toBe(10)
    expect(lerp(0, 10, 2)).toBe(20)
  })

  it('inverseLerp maps back and handles a degenerate range', () => {
    expect(inverseLerp(0, 10, 5)).toBe(0.5)
    expect(inverseLerp(4, 4, 4)).toBe(0)
    expect(remap(5, 0, 10, 100, 200)).toBe(150)
  })

  it('damp converges regardless of frame rate', () => {
    let slow = 0
    for (let i = 0; i < 60; i++) slow = damp(slow, 1, 5, 1 / 30)
    let fast = 0
    for (let i = 0; i < 120; i++) fast = damp(fast, 1, 5, 1 / 60)
    expect(slow).toBeCloseTo(fast, 5)
    expect(slow).toBeGreaterThan(0.9)
    expect(slow).toBeLessThan(1)
  })

  it('smoothstep is clamped and eased', () => {
    expect(smoothstep(0, 1, -1)).toBe(0)
    expect(smoothstep(0, 1, 2)).toBe(1)
    expect(smoothstep(0, 1, 0.5)).toBe(0.5)
    expect(smootherstep(0, 1, 0.5)).toBe(0.5)
    expect(smoothstep(0, 1, 0.25)).toBeLessThan(0.25)
  })

  it('moveTowards steps but never overshoots', () => {
    expect(moveTowards(0, 10, 3)).toBe(3)
    expect(moveTowards(9, 10, 3)).toBe(10)
    expect(moveTowards(10, 0, 3)).toBe(7)
    expect(() => moveTowards(0, 1, -1)).toThrow(RangeError)
  })

  it('wrap loops into [min, max)', () => {
    expect(wrap(5, 0, 4)).toBe(1)
    expect(wrap(-1, 0, 4)).toBe(3)
    expect(wrap(4, 0, 4)).toBe(0)
    expect(wrap(0.5, 0, 1)).toBeCloseTo(0.5)
    expect(() => wrap(0, 4, 0)).toThrow(RangeError)
  })

  it('approxEqual compares within epsilon', () => {
    expect(approxEqual(1, 1 + 1e-9)).toBe(true)
    expect(approxEqual(1, 1.1)).toBe(false)
    expect(() => approxEqual(1, 1, -1)).toThrow(RangeError)
  })
})

describe('angle helpers', () => {
  it('converts between degrees and radians', () => {
    expect(toRadians(180)).toBeCloseTo(Math.PI)
    expect(toDegrees(Math.PI)).toBeCloseTo(180)
  })

  it('normalizeAngle lands in [0, 2π)', () => {
    expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI)
    expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI)
    expect(normalizeAngle(0)).toBe(0)
  })

  it('angleDelta takes the short way around', () => {
    expect(angleDelta(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2)
    expect(angleDelta(0, (3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2)
    expect(angleDelta(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(0.2 * Math.PI)
  })

  it('lerpAngle interpolates along the shortest arc', () => {
    expect(lerpAngle(0, Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 4)
    // Crossing the ±π seam must not spin the long way round.
    expect(lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5)).toBeCloseTo(Math.PI)
    expect(lerpAngle(0, Math.PI, 0)).toBe(0)
    // π and −π are the same direction; compare them modulo a full turn.
    expect(normalizeAngle(lerpAngle(0, Math.PI, 1))).toBeCloseTo(normalizeAngle(Math.PI))
  })

  it('moveTowardsAngle rotates and stops at the target', () => {
    expect(moveTowardsAngle(0, 1, 0.5)).toBeCloseTo(0.5)
    expect(moveTowardsAngle(0.2, 1, 10)).toBeCloseTo(1)
    expect(() => moveTowardsAngle(0, 1, -1)).toThrow(RangeError)
  })

  it('angleToVector produces unit vectors', () => {
    const vector = angleToVector(Math.PI / 3)
    expect(vector.x).toBeCloseTo(0.5)
    expect(vector.y).toBeCloseTo(Math.sqrt(3) / 2)
    expect(fromAngle2(0)).toEqual({ x: 1, y: 0 })
  })
})

describe('Vec2', () => {
  const a = { x: 3, y: 4 }

  it('adds, subtracts, scales and multiplies component-wise', () => {
    expect(add2(a, { x: 1, y: 2 })).toEqual({ x: 4, y: 6 })
    expect(sub2(a, { x: 1, y: 2 })).toEqual({ x: 2, y: 2 })
    expect(scale2(a, 2)).toEqual({ x: 6, y: 8 })
    expect(mul2(a, { x: 2, y: 3 })).toEqual({ x: 6, y: 12 })
    expect(negate2(a)).toEqual({ x: -3, y: -4 })
  })

  it('computes dot, cross, length and distance', () => {
    expect(dot2(a, { x: 2, y: 1 })).toBe(10)
    expect(cross2({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1)
    expect(lengthSq2(a)).toBe(25)
    expect(length2(a)).toBe(5)
    expect(distance2(a, { x: 0, y: 0 })).toBe(5)
    expect(distanceSq2(a, { x: 0, y: 0 })).toBe(25)
  })

  it('normalizes, and a zero vector stays zero instead of NaN', () => {
    expect(normalize2(a)).toEqual({ x: 0.6, y: 0.8 })
    expect(normalize2({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 })
  })

  it('reuses the provided out object (zero-GC)', () => {
    const out = { x: 0, y: 0 }
    expect(add2(a, { x: 1, y: 1 }, out)).toBe(out)
    expect(out).toEqual({ x: 4, y: 5 })
    expect(lerp2({ x: 0, y: 0 }, { x: 2, y: 4 }, 0.5, out)).toBe(out)
    expect(out).toEqual({ x: 1, y: 2 })
  })

  it('rotates, reflects and takes angles', () => {
    const rotated = rotate2({ x: 1, y: 0 }, Math.PI / 2)
    expect(rotated.x).toBeCloseTo(0)
    expect(rotated.y).toBeCloseTo(1)
    expect(perp2({ x: 2, y: 3 })).toEqual({ x: -3, y: 2 })
    expect(angle2({ x: 0, y: 1 })).toBeCloseTo(Math.PI / 2)
  })

  it('setLength and limit shape the vector', () => {
    expect(setLength2(a, 10)).toEqual({ x: 6, y: 8 })
    expect(setLength2({ x: 0, y: 0 }, 5)).toEqual({ x: 0, y: 0 })
    expect(limit2(a, 10)).toEqual(a)
    const limited = limit2(a, 2.5)
    expect(length2(limited)).toBeCloseTo(2.5)
    expect(() => limit2(a, -1)).toThrow(RangeError)
  })

  it('vec2 fills an existing object', () => {
    const out = { x: 9, y: 9 }
    expect(vec2(1, 2, out)).toBe(out)
    expect(out).toEqual({ x: 1, y: 2 })
    expect(vec2()).toEqual({ x: 0, y: 0 })
  })
})

describe('Vec3', () => {
  it('runs the core 3D operations', () => {
    const a = { x: 1, y: 2, z: 3 }
    const b = { x: 4, y: 5, z: 6 }
    expect(add3(a, b)).toEqual({ x: 5, y: 7, z: 9 })
    expect(sub3(b, a)).toEqual({ x: 3, y: 3, z: 3 })
    expect(scale3(a, 2)).toEqual({ x: 2, y: 4, z: 6 })
    expect(dot3(a, b)).toBe(32)
    expect(lengthSq3(a)).toBe(14)
    expect(length3({ x: 3, y: 4, z: 0 })).toBe(5)
    expect(distance3(b, { x: 0, y: 0, z: 0 })).toBeCloseTo(Math.sqrt(77))
    expect(cross3({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toEqual({ x: 0, y: 0, z: 1 })
    expect(normalize3({ x: 0, y: 0, z: 0 })).toEqual({ x: 0, y: 0, z: 0 })
    expect(lerp3({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }, 0.5)).toEqual({ x: 1, y: 2, z: 3 })
    expect(vec3(1, 2, 3)).toEqual({ x: 1, y: 2, z: 3 })
  })
})

describe('easing', () => {
  it('every curve maps 0 → 0 and 1 → 1', () => {
    for (const [name, fn] of Object.entries(ease)) {
      expect(fn(0), `${name}(0)`).toBeCloseTo(0, 6)
      expect(fn(1), `${name}(1)`).toBeCloseTo(1, 6)
    }
  })

  it('easeInQuad lags behind linear, easeOutQuad leads it', () => {
    expect(ease.easeInQuad(0.5)).toBeLessThan(0.5)
    expect(ease.easeOutQuad(0.5)).toBeGreaterThan(0.5)
    expect(ease.easeInOutCubic(0.5)).toBeCloseTo(0.5)
  })

  it('applyEase resolves by name', () => {
    expect(applyEase('linear', 0.3)).toBe(0.3)
    expect(applyEase('easeOutBack', 1)).toBeCloseTo(1)
    expect(applyEase('easeInExpo', 0)).toBe(0)
    expect(applyEase('easeOutExpo', 1)).toBe(1)
  })
})

describe('curves', () => {
  it('cubicBezier hits the endpoints', () => {
    expect(cubicBezier(0, 10, 20, 30, 0)).toBe(0)
    expect(cubicBezier(0, 10, 20, 30, 1)).toBe(30)
    expect(cubicBezier(0, 0, 1, 1, 0.5)).toBeCloseTo(0.5)
  })

  it('cubicBezierPoint interpolates 2D control points', () => {
    const start = { x: 0, y: 0 }
    const end = { x: 10, y: 10 }
    expect(cubicBezierPoint(start, start, end, end, 0)).toEqual({ x: 0, y: 0 })
    expect(cubicBezierPoint(start, start, end, end, 1)).toEqual({ x: 10, y: 10 })
    const middle = cubicBezierPoint(start, { x: 0, y: 10 }, { x: 10, y: 0 }, end, 0.5)
    expect(middle.x).toBeCloseTo(5)
    expect(middle.y).toBeCloseTo(5)
  })

  it('catmullRom passes exactly through p1 and p2', () => {
    expect(catmullRom(10, 20, 30, 40, 0)).toBe(20)
    expect(catmullRom(10, 20, 30, 40, 1)).toBe(30)
    expect(catmullRom(10, 20, 30, 40, 0.5)).toBeCloseTo(25)
    const point = catmullRomPoint({ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }, 0)
    expect(point).toEqual({ x: 1, y: 2 })
  })

  it('samplePolyline walks the segments and validates input', () => {
    const points = [0, 0, 10, 0, 10, 10]
    expect(samplePolyline(points, 3, 0)).toEqual({ x: 0, y: 0 })
    expect(samplePolyline(points, 3, 0.5)).toEqual({ x: 10, y: 0 })
    expect(samplePolyline(points, 3, 1)).toEqual({ x: 10, y: 10 })
    expect(samplePolyline(points, 3, 0.25)).toEqual({ x: 5, y: 0 })
    // Out-of-range parameters clamp instead of walking off the path.
    expect(samplePolyline(points, 3, -5)).toEqual({ x: 0, y: 0 })
    expect(samplePolyline(points, 3, 5)).toEqual({ x: 10, y: 10 })
    expect(() => samplePolyline(points, 1, 0)).toThrow(RangeError)
    expect(() => samplePolyline([0, 0, 1], 3, 0)).toThrow(RangeError)
  })
})
