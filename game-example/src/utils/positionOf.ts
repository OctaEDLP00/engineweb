import type { ComponentType, Entity } from '@engineweb/signal-ecs'
import { MAX_ENTITIES } from '../const'
import type { XY } from '../types'

export const posStore = new Float32Array(MAX_ENTITIES * 2)
export const Position: ComponentType<XY> = {
  name: 'position',
  arity: 2,
  read(entity: Entity, out: Float32Array): XY {
    out[0] = posStore[entity * 2]
    out[1] = posStore[entity * 2 + 1]
    return { x: out[0], y: out[1] }
  },
  write(entity: Entity, value: XY): void {
    posStore[entity * 2] = value.x
    posStore[entity * 2 + 1] = value.y
  },
}

export function positionOf(entity: Entity): XY {
  return { x: posStore[entity * 2], y: posStore[entity * 2 + 1] }
}
