/**
 * Seamless 2 s ambient pad: every partial completes a whole number of cycles
 * over the loop (110 / 165 / 220 Hz × 2 s), so the buffer repeats without a click.
 */
export function createAmbientBuffer(context: AudioContext): AudioBuffer {
  const seconds = 2
  const frames = Math.floor(context.sampleRate * seconds)
  const buffer = context.createBuffer(1, frames, context.sampleRate)
  const data = buffer.getChannelData(0)
  const step = 1 / context.sampleRate
  let peak = 1e-6
  for (let i = 0; i < frames; i++) {
    const t = i * step
    const sample =
      Math.sin(2 * Math.PI * 110 * t) * 0.6 +
      Math.sin(2 * Math.PI * 165 * t) * 0.3 +
      Math.sin(2 * Math.PI * 220 * t) * 0.15
    data[i] = sample
    const magnitude = sample < 0 ? -sample : sample
    if (magnitude > peak) peak = magnitude
  }
  const gain = 0.32 / peak
  for (let i = 0; i < frames; i++) data[i] *= gain
  return buffer
}
