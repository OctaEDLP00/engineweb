export function firstGamepad(): Gamepad | undefined {
  if (typeof navigator.getGamepads !== 'function') return undefined
  const pads = navigator.getGamepads()
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i]
    if (pad && pad.connected) return pad
  }
  return undefined
}
