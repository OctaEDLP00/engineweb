import type { MemoryInfo, PerformanceWithMemory } from './types.js'

function resolvePerformance(
  performanceLike?: PerformanceWithMemory,
): PerformanceWithMemory | undefined {
  if (performanceLike !== undefined) return performanceLike
  if (typeof performance !== 'undefined') return performance as PerformanceWithMemory
  return undefined
}

function read(performanceLike?: PerformanceWithMemory): MemoryInfo | null {
  const target = resolvePerformance(performanceLike)
  const memory = target?.memory
  if (
    memory === undefined ||
    typeof memory.usedJSHeapSize !== 'number' ||
    typeof memory.totalJSHeapSize !== 'number' ||
    typeof memory.jsHeapSizeLimit !== 'number'
  ) {
    return null
  }
  return {
    usedJSHeapSize: memory.usedJSHeapSize,
    totalJSHeapSize: memory.totalJSHeapSize,
    jsHeapSizeLimit: memory.jsHeapSizeLimit,
  }
}

/**
 * Snapshot of the JS heap from `performance.memory`.
 *
 * Chromium exposes this as a non-standard property; Firefox, Safari and Node
 * do not — in those hosts this returns `null` instead of throwing, so the
 * same overlay code runs everywhere. Pass a duck-typed `performance` in
 * tests.
 *
 * For the standard (and much more accurate) API see
 * `performance.measureUserAgentSpecificMemory()`, which requires a
 * cross-origin-isolated page and returns a promise.
 *
 * @example
 * ```typescript
 * const info = memoryInfo()
 * if (info) {
 *   const usedMb = info.usedJSHeapSize / 1048576
 *   overlay.setText(`${usedMb.toFixed(1)} MB heap`)
 * }
 * ```
 */
export function memoryInfo(performanceLike?: PerformanceWithMemory): MemoryInfo | null {
  return read(performanceLike)
}

/**
 * Fraction of the JS heap currently in use, in `(0, 1]` — `null` when the
 * browser does not expose the heap or the limit is zero. Useful for
 * triggering asset eviction before the browser starts throwing OOM.
 *
 * @example
 * ```typescript
 * const pressure = memoryPressure()
 * if (pressure !== null && pressure > 0.9) unloadIdleAssets()
 * ```
 */
export function memoryPressure(performanceLike?: PerformanceWithMemory): number | null {
  const info = read(performanceLike)
  if (info === null || !(info.jsHeapSizeLimit > 0)) return null
  return info.usedJSHeapSize / info.jsHeapSizeLimit
}
