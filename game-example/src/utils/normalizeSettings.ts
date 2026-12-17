import { DEFAULT_SETTINGS } from '../const'
import type { Settings } from '../types'

export function normalizeSettings(parsed: Partial<Settings> | undefined): Settings {
  if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS }
  return {
    volume:
      typeof parsed.volume === 'number' ?
        Math.min(1, Math.max(0, parsed.volume))
      : DEFAULT_SETTINGS.volume,
    muted: parsed.muted === true,
    difficulty:
      parsed.difficulty === 'easy' || parsed.difficulty === 'hard' ? parsed.difficulty : 'normal',
    ghost: parsed.ghost !== false,
    meteors: parsed.meteors !== false,
    seed: Number.isInteger(parsed.seed) ? (parsed.seed as number) : DEFAULT_SETTINGS.seed,
    mouseDrive: parsed.mouseDrive === true,
  }
}
