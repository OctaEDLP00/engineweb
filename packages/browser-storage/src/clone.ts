/**
 * Deep-clones values on the way in and out of a backend so callers can never
 * mutate stored state through a shared reference.
 */

/**
 * Clones a structured-cloneable value.
 *
 * Uses the platform `structuredClone` when available and falls back to a JSON
 * round-trip on older runtimes. `undefined` is preserved as-is because JSON
 * cannot represent it.
 *
 * @throws {TypeError} When the value cannot be cloned.
 */
export function cloneValue<T>(value: T): T {
  if (value === undefined) return value
  if (typeof structuredClone === 'function') return structuredClone(value)

  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new TypeError(`Unable to clone storage value: ${reason}`, { cause: error })
  }
}
