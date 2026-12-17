# `@engineweb/game-math`

Math utilities for games — zero-GC `Vec2`/`Vec3` operations, scalar interpolation, angle helpers, easing curves and spline sampling.

No dependency on any other package. Every hot-path operation writes into a caller-provided `out` object, so a frame loop allocates nothing.

## Features

- **Scalar helpers** — `clamp`, `lerp`, `inverseLerp`, `remap`, `damp` (frame-rate independent), `smoothstep`/`smootherstep`, `moveTowards`, `wrap`, `approxEqual`.
- **`Vec2` + `Vec3`** — add/sub/scale/dot/cross/length/distance/normalize/lerp/rotate/perp, each taking an optional `out` target (zero-GC).
- **Angle helpers** — `toRadians`/`toDegrees`, `normalizeAngle`, `angleDelta` (shortest arc), `lerpAngle`, `moveTowardsAngle`.
- **Easing** — Penner-style `ease.*` curves (`linear`, quad/cubic/sine/expo in-out, `easeOutBack`) plus `applyEase(name, t)`.
- **Curves** — scalar and 2D `cubicBezier`, `catmullRom` (smooth path through waypoints) and `samplePolyline` for camera rails.
- **Safe by default** — normalizing a zero vector returns `(0, 0)` instead of `NaN`, and every range argument is validated with `RangeError`.
- **Zero dependencies**, ESM-only, fully typed.

## Installation

```bash
pnpm add @engineweb/game-math
```

## Usage

```typescript
import { clamp, damp, lerp, normalize2, vec2 } from '@engineweb/game-math'

// Scalar
const health = clamp(damage, 0, 100)
const alpha = lerp(0, 1, progress)

// Vectors — pass `out` and the loop never allocates
const scratch = vec2()
const velocity = normalize2({ x: 3, y: 4 }, scratch) // (0.6, 0.8)
```

### Angles

```typescript
import { angleDelta, lerpAngle, moveTowardsAngle, toRadians } from '@engineweb/game-math'

const heading = toRadians(90)
const turn = angleDelta(heading, targetHeading) // shortest signed difference
const next = moveTowardsAngle(heading, targetHeading, turnSpeed * dt)
```

### Easing and curves

```typescript
import { applyEase, catmullRom, ease, samplePolyline } from '@engineweb/game-math'

const offset = lerp(0, 40, applyEase('easeOutBack', t))

const rail = [0, 0, 100, 0, 100, 100]
const camera = samplePolyline(rail, 3, 0.25) // { x: 50, y: 0 }
```

## API

### Scalar

| Function | Description |
| --- | --- |
| `clamp(value, min, max)` | Clamp into `[min, max]`. Throws `RangeError` when `min > max`. |
| `lerp(a, b, t)` | Linear interpolation; `t` is not clamped (extrapolates). |
| `inverseLerp(a, b, value)` | Where `value` sits between `a` and `b`, as `0..1`. `0` when `a === b`. |
| `remap(value, inMin, inMax, outMin, outMax)` | Map a range onto another range. |
| `damp(current, target, lambda, dt)` | Frame-rate independent exponential smoothing. |
| `smoothstep(e0, e1, v)` / `smootherstep(…)` | Hermite (quintic) interpolation, clamped to `[0, 1]`. |
| `moveTowards(current, target, maxDelta)` | Step toward a value without overshooting. |
| `wrap(value, min, max)` | Wrap into `[min, max)` (toroidal worlds). |
| `approxEqual(a, b, epsilon?)` | Float comparison within an absolute epsilon. |

### `Vec2` / `Vec3`

Every operation takes an optional trailing `out` parameter; without it a fresh object is returned.

```typescript
add2(a, b, out?) sub2(a, b, out?) scale2(a, scalar, out?) mul2(a, b, out?)
dot2(a, b) cross2(a, b) length2(a) lengthSq2(a) distance2(a, b) distanceSq2(a, b)
normalize2(a, out?) negate2(a, out?) lerp2(a, b, t, out?) rotate2(a, radians, out?)
perp2(a, out?) angle2(a) fromAngle2(radians, out?) setLength2(a, length, out?)
limit2(a, max, out?) vec2(x?, y?, out?)
```

```typescript
vec3(x?, y?, z?, out?) add3 sub3 scale3 dot3 cross3 length3 lengthSq3
distance3 distanceSq3 normalize3 lerp3
```

### Angles

| Function | Description |
| --- | --- |
| `toRadians(deg)` / `toDegrees(rad)` | Degree conversion. |
| `normalizeAngle(rad)` | Into `[0, 2π)`. |
| `angleDelta(from, to)` | Shortest signed difference in `(-π, π]`. |
| `lerpAngle(from, to, t)` | Interpolate along the shortest arc. |
| `moveTowardsAngle(rad, target, maxDelta)` | Rotate toward a target without overshooting. |
| `angleToVector(rad)` | Unit `(x, y)` at that direction. |

### Easing

```typescript
ease.linear
ease.easeInQuad / easeOutQuad / easeInOutQuad
ease.easeInCubic / easeOutCubic / easeInOutCubic
ease.easeInSine / easeOutSine / easeInOutSine
ease.easeInExpo / easeOutExpo
ease.easeOutBack
applyEase(name: EaseName, t: number): number
```

### Curves

| Function | Description |
| --- | --- |
| `cubicBezier(p0, p1, p2, p3, t)` | Scalar cubic Bézier. |
| `cubicBezierPoint(p0, p1, p2, p3, t, out?)` | 2D cubic Bézier path. |
| `catmullRom(p0, p1, p2, p3, t)` | Spline that passes exactly through `p1`/`p2`. |
| `catmullRomPoint(p0, p1, p2, p3, t, out?)` | 2D version. |
| `samplePolyline(points, count, t, out?)` | Walk a flat `[x, y, …]` polyline; `t` clamps to `[0, 1]`. |

## Notes

- **Zero-GC scope.** Pass `out` to any vector op and the call allocates; `vec2()`/`vec3()` without `out` are for setup code, not per-frame code.
- **`lerp` does not clamp `t`.** That is deliberate — camera easing and overshoot curves need extrapolation. Clamp yourself when you need the `0..1` box.
- **`damp` over `lerp`.** Interpolating by a fixed `t` per frame makes motion frame-rate dependent; `damp` takes `dt` and converges at the same speed on 60 Hz and 144 Hz displays.
- **`angleDelta` returns `(-π, π]`.** Exactly-π differences resolve to `-π`; both directions are equally short there.
- **`normalize2`/`normalize3` of a zero vector** return `(0, 0)`/`(0, 0, 0)` — dividing by a stopped velocity cannot produce `NaN`.
- **Not a linear-algebra library.** No matrices or quaternions: this package covers the 2D/2.5D game work the rest of the collection needs.

## License

MIT
