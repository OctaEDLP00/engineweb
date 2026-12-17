import type { Button } from '../const.js'
import type { GamepadFamily } from '../types/gamepad.js'

const LABELS: Record<Button, Record<GamepadFamily, string>> = {
  [0]: { xbox: 'A', playstation: 'Cross', nintendo: 'B', generic: 'South' },
  [1]: { xbox: 'B', playstation: 'Circle', nintendo: 'A', generic: 'East' },
  [2]: { xbox: 'X', playstation: 'Square', nintendo: 'Y', generic: 'West' },
  [3]: { xbox: 'Y', playstation: 'Triangle', nintendo: 'X', generic: 'North' },
  [4]: { xbox: 'LB', playstation: 'L1', nintendo: 'L', generic: 'Left bumper' },
  [5]: { xbox: 'RB', playstation: 'R1', nintendo: 'R', generic: 'Right bumper' },
  [6]: { xbox: 'LT', playstation: 'L2', nintendo: 'ZL', generic: 'Left trigger' },
  [7]: { xbox: 'RT', playstation: 'R2', nintendo: 'ZR', generic: 'Right trigger' },
  [8]: { xbox: 'View', playstation: 'Share', nintendo: 'Minus', generic: 'Select' },
  [9]: { xbox: 'Menu', playstation: 'Options', nintendo: 'Plus', generic: 'Start' },
  [10]: { xbox: 'LS', playstation: 'L3', nintendo: 'L3', generic: 'Left stick' },
  [11]: { xbox: 'RS', playstation: 'R3', nintendo: 'R3', generic: 'Right stick' },
  [12]: { xbox: 'D-pad up', playstation: 'D-pad up', nintendo: 'D-pad up', generic: 'D-pad up' },
  [13]: {
    xbox: 'D-pad down',
    playstation: 'D-pad down',
    nintendo: 'D-pad down',
    generic: 'D-pad down',
  },
  [14]: {
    xbox: 'D-pad left',
    playstation: 'D-pad left',
    nintendo: 'D-pad left',
    generic: 'D-pad left',
  },
  [15]: {
    xbox: 'D-pad right',
    playstation: 'D-pad right',
    nintendo: 'D-pad right',
    generic: 'D-pad right',
  },
  [16]: { xbox: 'Guide', playstation: 'PS', nintendo: 'Home', generic: 'Home' },
}

/**
 * Human-readable label for an abstract button on a given controller family.
 *
 * @param button Abstract button index.
 * @param family Family reported by {@link PadState.family}.
 * @returns Xbox / PlayStation / Nintendo glyph, or a generic name.
 *
 * @example
 * ```typescript
 * buttonLabel(Button.South, 'xbox') // 'A'
 * buttonLabel(Button.South, 'playstation') // 'Cross'
 * buttonLabel(Button.South, 'nintendo') // 'B'
 * ```
 */
export function buttonLabel(button: Button, family: GamepadFamily): string {
  const entry = LABELS[button]
  return entry ? entry[family] : 'Unknown'
}
