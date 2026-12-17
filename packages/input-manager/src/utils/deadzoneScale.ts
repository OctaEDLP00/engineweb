/**
 * Radial deadzone multiplier for a 2D stick.
 *
 * Values inside the deadzone collapse to zero; values outside are rescaled so
 * the usable range still reaches `1`. The scale is radial, so diagonals do not
 * drift towards the axes like per-axis deadzones do.
 *
 * @param x Raw X axis in `[-1, 1]`.
 * @param y Raw Y axis in `[-1, 1]`.
 * @param deadzone Radius in `[0, 1)` below which input is ignored.
 * @returns Multiplier to apply to both axes (`0` inside the deadzone).
 *
 * @example
 * ```typescript
 * const scale = deadzoneScale(x, y, 0.15)
 * const stickX = x * scale
 * const stickY = y * scale
 * ```
 */
export function deadzoneScale(x: number, y: number, deadzone: number): number {
  const dz = deadzone > 0 ? deadzone : 0
  if (!(dz < 1)) return 0
  const magnitude = Math.sqrt(x * x + y * y)
  if (!Number.isFinite(magnitude) || magnitude === 0 || magnitude <= dz) return 0
  const normalized = Math.min(1, (magnitude - dz) / (1 - dz))
  return normalized / magnitude
}
