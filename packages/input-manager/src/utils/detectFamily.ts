import type { GamepadFamily } from '../types/gamepad.js'

// Vendor ids are the most reliable signal: 045e = Microsoft, 054c = Sony,
// 057e = Nintendo. Names are matched too because not every browser includes
// the vendor id in `Gamepad.id`.
const XBOX = /xbox|xinput|microsoft|\b045e\b/i
const PLAYSTATION = /playstation|dualshock|dualsense|sony|\b054c\b/i
const NINTENDO = /nintendo|switch|joy-?con|pro controller|\b057e\b/i

/**
 * Infers the controller family from a native `Gamepad.id` string.
 *
 * @param id Native gamepad id, e.g. `"Xbox Wireless Controller (Vendor: 045e)"`.
 * @returns `'xbox'`, `'playstation'`, `'nintendo'` or `'generic'`.
 */
export function detectFamily(id: string): GamepadFamily {
  if (!id) return 'generic'
  if (XBOX.test(id)) return 'xbox'
  if (PLAYSTATION.test(id)) return 'playstation'
  if (NINTENDO.test(id)) return 'nintendo'
  return 'generic'
}
