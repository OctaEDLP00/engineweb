import { createHeightmapChunk } from '@engineweb/worker-terrain'
import type { LevelData } from '../types'
import { CELL } from '../const'

export function paintBackdrop(
  target: CanvasRenderingContext2D,
  level: LevelData,
  walls: ReadonlySet<string>,
  seed: number,
): void {
  const chunk = createHeightmapChunk({ size: level.width, lod: 3, seed })
  const side = Math.sqrt(chunk.positions.length / 3)
  const heights = new Float32Array(level.width * level.height)
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  const sample = (gx: number, gy: number): number => {
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const x1 = Math.min(side - 1, x0 + 1)
    const y1 = Math.min(side - 1, y0 + 1)
    const fx = gx - x0
    const fy = gy - y0
    const h = (ix: number, iy: number): number => chunk.positions[(iy * side + ix) * 3 + 1]
    return (
      h(x0, y0) * (1 - fx) * (1 - fy) +
      h(x1, y0) * fx * (1 - fy) +
      h(x0, y1) * (1 - fx) * fy +
      h(x1, y1) * fx * fy
    )
  }
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      const h = sample(
        (cx / (level.width - 1)) * (side - 1),
        (cy / (level.height - 1)) * (side - 1),
      )
      heights[cy * level.width + cx] = h
      if (h < min) min = h
      if (h > max) max = h
    }
  }
  const span = Math.max(1e-6, max - min)
  for (let cy = 0; cy < level.height; cy++) {
    for (let cx = 0; cx < level.width; cx++) {
      if (walls.has(`${cx},${cy}`)) {
        target.fillStyle = '#21262d'
      } else {
        const t = (heights[cy * level.width + cx] - min) / span
        const g = Math.round(22 + t * 34)
        target.fillStyle = `rgb(${g - 6},${g + 8},${g + 14})`
      }
      target.fillRect(cx * CELL, cy * CELL, CELL, CELL)
    }
  }
}
