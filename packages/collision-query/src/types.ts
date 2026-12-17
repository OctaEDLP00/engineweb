export interface CollisionWorldOptions {
  /**
   * Uniform cell edge in world units. Must be a finite number `> 0`. Pick
   * roughly the diameter of a typical entity so buckets stay short.
   */
  cellSize: number
  /**
   * Maximum entity count. Must be a positive integer; valid ids satisfy
   * `0 <= id < capacity`.
   */
  capacity: number
}

/** Axis-aligned bounding box, in world units. */
export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}
