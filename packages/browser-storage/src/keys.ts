/** Shared key validation used by every backend. */

/**
 * Rejects keys that cannot be stored consistently across backends.
 *
 * @throws {TypeError} When the key is not a non-empty string.
 */
export function assertKey(key: string): void {
  if (typeof key !== 'string' || key.length === 0) {
    throw new TypeError('Storage key must be a non-empty string.')
  }
}
