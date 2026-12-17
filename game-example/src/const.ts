import type { Settings } from './types'

export const CELL = 32
export const PLAYER_SPEED = 170
export const ENEMY_SPEEDS = { easy: 70, normal: 95, hard: 130 } as const
export const PICKUP_RADIUS = 15
export const HIT_RADIUS = 13
export const IFRAMES_SECONDS = 1.5
export const MAX_ENTITIES = 32

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.8,
  muted: false,
  difficulty: 'normal',
  ghost: true,
  meteors: true,
  seed: 7,
  mouseDrive: false,
}
