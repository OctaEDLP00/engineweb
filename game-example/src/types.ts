import type { Vec2 } from '@engineweb/async-pathfinder'
import type { Entity } from '@engineweb/signal-ecs'
import { ENEMY_SPEEDS } from './const'

export type Difficulty = keyof typeof ENEMY_SPEEDS

export interface Settings {
  volume: number
  muted: boolean
  difficulty: Difficulty
  ghost: boolean
  meteors: boolean
  seed: number
  mouseDrive: boolean
}

export interface LevelData {
  width: number
  height: number
  walls: Array<string>
  playerSpawn: Vec2
  enemySpawns: Array<Vec2>
  orbs: Array<Vec2>
}

export interface XY {
  x: number
  y: number
}

export interface Enemy {
  entity: Entity
  waypoints: Array<Vec2>
  search: AsyncGenerator<number, Array<Vec2>> | undefined
  busy: boolean
  repathIn: number
}

export interface Orb {
  entity: Entity
  taken: boolean
}
