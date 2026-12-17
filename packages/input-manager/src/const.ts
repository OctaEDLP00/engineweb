/**
 * Abstract button positions from the W3C "standard" gamepad mapping.
 *
 * The names are positional (`South`, `East`, …) because the printed label
 * depends on the controller family: `South` is **A** on Xbox, **Cross** on
 * PlayStation and **B** on Nintendo. Use {@link buttonLabel} to render the
 * right glyph for a given family.
 */
export const Button = {
  /** Bottom face button: A (Xbox) / Cross (PlayStation) / B (Nintendo). */
  South: 0,
  /** Right face button: B / Circle / A. */
  East: 1,
  /** Left face button: X / Square / Y. */
  West: 2,
  /** Top face button: Y / Triangle / X. */
  North: 3,
  /** Left shoulder: LB / L1 / L. */
  LeftBumper: 4,
  /** Right shoulder: RB / R1 / R. */
  RightBumper: 5,
  /** Left analog trigger: LT / L2 / ZL. */
  LeftTrigger: 6,
  /** Right analog trigger: RT / R2 / ZR. */
  RightTrigger: 7,
  /** Back / View / Share / Minus. */
  Select: 8,
  /** Start / Menu / Options / Plus. */
  Start: 9,
  /** Left stick click: LS / L3. */
  LeftStick: 10,
  /** Right stick click: RS / R3. */
  RightStick: 11,
  /** D-pad up. */
  DpadUp: 12,
  /** D-pad down. */
  DpadDown: 13,
  /** D-pad left. */
  DpadLeft: 14,
  /** D-pad right. */
  DpadRight: 15,
  /** Guide / PS / Home. */
  Home: 16,
} as const

/** Union of every abstract button index. */
export type Button = (typeof Button)[keyof typeof Button]

/** Default number of controllers a {@link GamepadManager} tracks. */
export const DEFAULT_MAX_PADS = 4

/** Default radial deadzone applied to both analog sticks. */
export const DEFAULT_DEADZONE = 0.15

/** Default deadzone applied to analog triggers. */
export const DEFAULT_TRIGGER_DEADZONE = 0.1

/** Default analog value at which a button counts as pressed. */
export const DEFAULT_BUTTON_THRESHOLD = 0.5

/** Bit capacity of the per-pad button masks. */
export const MAX_BUTTONS = 32

/**
 * Bitmask for an abstract button.
 *
 * @param button Button index from {@link Button}.
 * @returns `1 << button`, safe for every supported index (`0..16`).
 */
export function buttonMask(button: Button): number {
  return 1 << button
}

/**
 * Human-readable labels for every `KeyboardEvent.code` the library knows.
 *
 * Keys are physical `code` values (`'KeyA'`, `'ArrowLeft'`, `'Space'`) —
 * layout independent — and values are what you would print on screen. The
 * union of the keys is exported as {@link CodeKeys}, so `keyboard()` gets
 * autocomplete on every supported key.
 *
 * @example
 * ```typescript
 * keyLabel('KeyA') // 'A'
 * keyLabel('ArrowLeft') // '←'
 * ```
 */
export const KEYBOARD_MAP = {
  // Letters
  KeyA: 'A',
  KeyB: 'B',
  KeyC: 'C',
  KeyD: 'D',
  KeyE: 'E',
  KeyF: 'F',
  KeyG: 'G',
  KeyH: 'H',
  KeyI: 'I',
  KeyJ: 'J',
  KeyK: 'K',
  KeyL: 'L',
  KeyM: 'M',
  KeyN: 'N',
  KeyO: 'O',
  KeyP: 'P',
  KeyQ: 'Q',
  KeyR: 'R',
  KeyS: 'S',
  KeyT: 'T',
  KeyU: 'U',
  KeyV: 'V',
  KeyW: 'W',
  KeyX: 'X',
  KeyY: 'Y',
  KeyZ: 'Z',
  // Digits (top row)
  Digit0: '0',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
  // Punctuation (US layout)
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  // Whitespace and editing
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: '⌫',
  Delete: 'Del',
  Insert: 'Ins',
  // Navigation
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  // Locks and system
  Escape: 'Esc',
  CapsLock: 'Caps',
  NumLock: 'Num',
  ScrollLock: 'Scroll',
  PrintScreen: 'PrtSc',
  Pause: 'Pause',
  // Modifiers
  ShiftLeft: 'LShift',
  ShiftRight: 'RShift',
  ControlLeft: 'LCtrl',
  ControlRight: 'RCtrl',
  AltLeft: 'LAlt',
  AltRight: 'RAlt',
  MetaLeft: 'LMeta',
  MetaRight: 'RMeta',
  ContextMenu: 'Menu',
  // Numpad
  Numpad0: 'Num0',
  Numpad1: 'Num1',
  Numpad2: 'Num2',
  Numpad3: 'Num3',
  Numpad4: 'Num4',
  Numpad5: 'Num5',
  Numpad6: 'Num6',
  Numpad7: 'Num7',
  Numpad8: 'Num8',
  Numpad9: 'Num9',
  NumpadAdd: 'Num+',
  NumpadSubtract: 'Num-',
  NumpadMultiply: 'Num*',
  NumpadDivide: 'Num/',
  NumpadDecimal: 'Num.',
  NumpadEnter: 'NumEnter',
  // Function keys
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  F4: 'F4',
  F5: 'F5',
  F6: 'F6',
  F7: 'F7',
  F8: 'F8',
  F9: 'F9',
  F10: 'F10',
  F11: 'F11',
  F12: 'F12',
  // Media and browser keys
  AudioVolumeMute: 'Mute',
  AudioVolumeDown: 'Vol-',
  AudioVolumeUp: 'Vol+',
  MediaPlayPause: '⏯',
  MediaPlay: '▶',
  MediaPause: '⏸',
  MediaStop: '⏹',
  MediaRecord: '⏺',
  MediaTrackNext: '⏭',
  MediaTrackPrevious: '⏮',
  BrowserBack: '◀',
  BrowserForward: '▶',
  BrowserRefresh: '↻',
  BrowserSearch: '🔍',
  BrowserHome: '⌂',
  BrowserFavorites: '★',
  BrowserStop: '✕',
} as const

/** Union of every `KeyboardEvent.code` known to {@link KEYBOARD_MAP}. */
export type CodeKeys = keyof typeof KEYBOARD_MAP

/**
 * Label for a key code, for rendering on-screen key prompts.
 *
 * @param code `KeyboardEvent.code`, e.g. `'KeyA'`, `'ArrowLeft'` or `'Space'`.
 * @returns The mapped label, or the raw code when it is not in
 *   {@link KEYBOARD_MAP} (keeps unknown / future codes displayable).
 *
 * @example
 * ```typescript
 * keyLabel('KeyA') // 'A'
 * keyLabel('ArrowLeft') // '←'
 * keyLabel('MediaPlayPause') // '⏯'
 * keyLabel('Unidentified') // 'Unidentified'
 * ```
 */
export function keyLabel(code: string): string {
  return KEYBOARD_MAP[code as CodeKeys] ?? code
}
