/**
 * Clamps a motor intensity to `[0, 1]`. `NaN`, `-Infinity` and negative
 * values become `0`; `Infinity` becomes `1`.
 */
export default function clamp01(value: number): number {
  if (!(value > 0)) return 0
  return value > 1 ? 1 : value
}
