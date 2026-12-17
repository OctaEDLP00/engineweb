import type { Enemy, LevelData, Orb, Settings, XY } from './types'
import type { ComponentType, Entity } from '@engineweb/signal-ecs'
import type { Vec2 } from '@engineweb/async-pathfinder'
import { AssetPipeline } from '@engineweb/effect-asset-pipeline'
import { NetInterpolator } from '@engineweb/net-interpolator'
import { World } from '@engineweb/signal-ecs'
import { TypedSpatialHash } from '@engineweb/typed-spatial-hash'
import { findPath } from '@engineweb/async-pathfinder'
import { SynthEngine } from '@engineweb/audio-synthesis'
import { WasmPhysicsBinding } from '@engineweb/wasm-physics-binding'
import { BrowserStorage } from '@engineweb/browser-storage'
import { FullscreenManager } from '@engineweb/fullscreen-manager'
import { Haptics } from '@engineweb/haptics'
import {
  Button,
  InputManager,
  gamepadAxis,
  gamepadButton,
  keyboard,
} from '@engineweb/input-manager'
import { PointerLock } from '@engineweb/pointer-lock'
import { ScreenLifecycle } from '@engineweb/screen-lifecycle'
import { WakeLock } from '@engineweb/wake-lock'
import { AudioEngine } from '@engineweb/web-audio-engine'
import {
  CELL,
  ENEMY_SPEEDS,
  HIT_RADIUS,
  IFRAMES_SECONDS,
  MAX_ENTITIES,
  PICKUP_RADIUS,
  PLAYER_SPEED,
} from './const'
import {
  canvas2d,
  text,
  normalizeSettings,
  firstGamepad,
  inputElement,
  paintBackdrop,
  Position,
  positionOf,
  posStore,
  createAmbientBuffer,
  selectElement,
} from './utils'

// --- signal-ecs stores: Position (x, y) and Score live in flat SoA buffers ---
const scoreStore = new Float32Array(MAX_ENTITIES)
const Score: ComponentType<number> = {
  name: 'score',
  arity: 1,
  read(entity: Entity, out: Float32Array): number {
    out[0] = scoreStore[entity]
    return out[0]
  },
  write(entity: Entity, value: number): void {
    scoreStore[entity] = value
  },
}

async function boot(): Promise<void> {
  const { canvas, ctx } = canvas2d('game')
  const stage = text('stage')
  const scoreEl = text('score')
  const livesEl = text('lives')
  const fpsEl = text('fps')
  const overlay = text('overlay')
  const overlayText = text('overlay-text')
  const overlayButton = text('overlay-button')
  const pauseHint = text('paused')

  // browser-storage: settings live in IndexedDB, with an in-memory fallback
  // (private mode, SSR, workers). Keys are namespaced under `settings:`.
  const settingsStore = (await BrowserStorage.open({ database: 'engineweb-arena' })).namespace(
    'settings',
  )
  const saveSettings = (value: Settings): void => {
    void settingsStore.set('config', value).catch(() => {})
  }
  let stored: Partial<Settings> | undefined
  try {
    stored = await settingsStore.get<Partial<Settings>>('config')
  } catch {
    stored = undefined
  }
  const settings = normalizeSettings(stored)

  // input-manager: actions instead of device branches — keyboard, gamepad
  // sticks/d-pad and a shared pause binding all feed the same action layer.
  const input = new InputManager({ target: window, preventDefault: true })
  input.bind(
    'move-x',
    keyboard('KeyA', { scale: -1 }),
    keyboard('ArrowLeft', { scale: -1 }),
    keyboard('KeyD'),
    keyboard('ArrowRight'),
    gamepadAxis('leftX'),
    gamepadButton(Button.DpadLeft, { scale: -1 }),
    gamepadButton(Button.DpadRight),
  )
  input.bind(
    'move-y',
    keyboard('KeyW', { scale: -1 }),
    keyboard('ArrowUp', { scale: -1 }),
    keyboard('KeyS'),
    keyboard('ArrowDown'),
    gamepadAxis('leftY'),
    gamepadButton(Button.DpadUp, { scale: -1 }),
    gamepadButton(Button.DpadDown),
  )
  // `Escape` is deliberately left unbound: the browser keeps it for exiting
  // fullscreen / pointer lock, and `preventDefault` on it can trap the player.
  input.bind('pause', keyboard('KeyP'), gamepadButton(Button.Start))

  // haptics: mobile vibration plus dual-rumble on a connected controller.
  const haptics = new Haptics()
  const rumble = (duration: number, strongMagnitude: number, weakMagnitude: number): void => {
    const pad = firstGamepad()
    if (!pad || !haptics.isGamepadHapticsSupported(pad)) return
    void haptics.rumble(pad, { duration, strongMagnitude, weakMagnitude })
  }

  // wake-lock: requested once the player starts, released on game over.
  const wakeLock = new WakeLock()

  // fullscreen-manager: the stage fills the viewport (with an undistorted fit).
  const fullscreen = new FullscreenManager()
  const fullscreenButton = text('fullscreen-button')
  if (!fullscreen.isSupported) fullscreenButton.hidden = true
  fullscreenButton.addEventListener('click', () => {
    void fullscreen.toggle(stage)
  })

  // pointer-lock: optional "mouse drive" mode — relative movement steers the player.
  const pointerLock = new PointerLock({ element: canvas })
  const mouseDriveInput = inputElement('mousedrive')
  mouseDriveInput.checked = settings.mouseDrive
  mouseDriveInput.addEventListener('change', () => {
    settings.mouseDrive = mouseDriveInput.checked
    if (!settings.mouseDrive && pointerLock.isLocked) void pointerLock.exit()
    saveSettings(settings)
  })
  canvas.addEventListener('click', () => {
    if (settings.mouseDrive && !pointerLock.isLocked) void pointerLock.request(canvas)
  })

  // effect-asset-pipeline: level geometry arrives through the resilient loader
  const assets = new AssetPipeline({ concurrency: 2 })
  const level = JSON.parse(
    new TextDecoder().decode(await assets.load({ url: 'level.json', kind: 'binary' })),
  ) as LevelData
  const walls = new Set(level.walls)
  const passable = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < level.width && y < level.height && !walls.has(`${x},${y}`)
  const cellCenter = (cell: Vec2): XY => ({ x: (cell.x + 0.5) * CELL, y: (cell.y + 0.5) * CELL })
  const toCell = (p: XY): Vec2 => ({ x: Math.floor(p.x / CELL), y: Math.floor(p.y / CELL) })

  const backdrop = document.createElement('canvas')
  backdrop.width = level.width * CELL
  backdrop.height = level.height * CELL
  const backdropCtx = backdrop.getContext('2d')
  if (!backdropCtx) throw new Error('2D context unavailable')
  paintBackdrop(backdropCtx, level, walls, settings.seed)

  // signal-ecs world: player, chasers and orbs
  const world = new World(MAX_ENTITIES)
  world.registerComponent(Position)
  world.registerComponent(Score)
  const player = world.createEntity()
  const spawnPx = cellCenter(level.playerSpawn)
  Position.write(player, spawnPx)
  Score.write(player, 0)
  world.watch(Score, (_entity, value) => {
    scoreEl.textContent = String(value)
  })
  const enemies: Array<Enemy> = level.enemySpawns.map((spawnCell, i) => {
    const entity = world.createEntity()
    Position.write(entity, cellCenter(spawnCell))
    return { entity, waypoints: [], search: undefined, busy: false, repathIn: i * 0.25 }
  })
  const orbs: Array<Orb> = level.orbs.map(spawnCell => {
    const entity = world.createEntity()
    Position.write(entity, cellCenter(spawnCell))
    return { entity, taken: false }
  })
  const enemyIds = new Set(enemies.map(e => e.entity))
  const orbByEntity = new Map<Entity, Orb>(orbs.map(o => [o.entity, o]))

  // typed-spatial-hash: rebuilt every frame for pickups and hits
  const grid = new TypedSpatialHash({ cellSize: 24, capacity: MAX_ENTITIES })

  // net-interpolator: ghost trailing the player by 250 ms of recorded history
  const ghost = new NetInterpolator<XY>({ delayMs: 250, bufferSize: 90 })

  // wasm-physics-binding: no module ships with the demo, so the JS fallback
  // integrates ambient meteors over the same zero-copy memory contract
  const physics = new WasmPhysicsBinding({ moduleUrl: 'physics.wasm', maxBodies: 32 })
  await physics.init()
  // No module ships with the demo: expect the JS fallback (e.g. the dev
  // server answers /physics.wasm with HTML). The reason is always explicit.
  if (!physics.usingWasm) console.info('[arena] physics fallback:', physics.fallback)
  physics.gravity = 130
  for (let i = 0; i < 24; i++) {
    physics.addBody(
      [Math.random() * level.width * CELL, -Math.random() * 480, 0],
      [(Math.random() - 0.5) * 30, 30 + Math.random() * 50, 0],
    )
  }

  // audio-synthesis (FM blips) + web-audio-engine (graph, buses, spatial
  // playback): both are created on click, the browser gesture requirement.
  let synth: SynthEngine | undefined
  let audio: AudioEngine | undefined
  const applyAudio = (): void => {
    const level = settings.muted ? 0 : settings.volume
    synth?.setMasterVolume(level)
    audio?.getBus('ambient')?.setVolume(level)
  }
  overlayButton.addEventListener('click', () => {
    void (async () => {
      const context = new AudioContext()
      synth = new SynthEngine(context)
      await synth.init()
      audio = new AudioEngine(context)
      // Ambient drone pinned to the arena centre: walking away attenuates it
      // and strafing left/right pans it across the stereo field.
      audio
        .createBus('ambient', { volume: settings.muted ? 0 : settings.volume })
        .play(createAmbientBuffer(context), {
          loop: true,
          volume: 0.35,
          spatial: {
            position: { x: level.width * CELL * 0.5, y: level.height * CELL * 0.5, z: 0 },
            refDistance: 140,
            maxDistance: level.width * CELL,
            rolloffFactor: 1,
            panningModel: 'equalpower',
            distanceModel: 'inverse',
          },
        })
      await audio.resume()
      applyAudio()
      void wakeLock.request()
      overlay.hidden = true
    })()
  })

  // settings panel: persisted customization for sound and gameplay
  const settingsPanel = text('settings')
  const volumeInput = inputElement('volume')
  const volumeValue = text('volume-value')
  const muteInput = inputElement('mute')
  const difficultyInput = selectElement('difficulty')
  const ghostInput = inputElement('ghost')
  const meteorsInput = inputElement('meteors')
  const seedInput = inputElement('seed')
  volumeInput.value = String(Math.round(settings.volume * 100))
  volumeValue.textContent = volumeInput.value
  muteInput.checked = settings.muted
  difficultyInput.value = settings.difficulty
  ghostInput.checked = settings.ghost
  meteorsInput.checked = settings.meteors
  seedInput.value = String(settings.seed)
  text('settings-button').addEventListener('click', () => {
    settingsPanel.hidden = !settingsPanel.hidden
  })
  text('settings-close').addEventListener('click', () => {
    settingsPanel.hidden = true
  })
  volumeInput.addEventListener('input', () => {
    settings.volume = Number(volumeInput.value) / 100
    volumeValue.textContent = volumeInput.value
    applyAudio()
    saveSettings(settings)
  })
  muteInput.addEventListener('change', () => {
    settings.muted = muteInput.checked
    applyAudio()
    saveSettings(settings)
  })
  difficultyInput.addEventListener('change', () => {
    if (difficultyInput.value === 'easy' || difficultyInput.value === 'hard') {
      settings.difficulty = difficultyInput.value
    } else {
      settings.difficulty = 'normal'
    }
    saveSettings(settings)
  })
  ghostInput.addEventListener('change', () => {
    settings.ghost = ghostInput.checked
    saveSettings(settings)
  })
  meteorsInput.addEventListener('change', () => {
    settings.meteors = meteorsInput.checked
    saveSettings(settings)
  })
  text('seed-apply').addEventListener('click', () => {
    const seed = Math.floor(Number(seedInput.value))
    if (!Number.isInteger(seed)) return
    settings.seed = seed
    paintBackdrop(backdropCtx, level, walls, seed)
    saveSettings(settings)
  })

  const blip = (frequency: number): void => {
    synth?.playVoice({
      frequency,
      ratio: 2,
      index: 5,
      envelope: {
        attackSeconds: 0.005,
        decaySeconds: 0.09,
        sustainLevel: 0.5,
        releaseSeconds: 0.12,
      },
    })
  }

  let lives = 3
  let iframes = 0
  let over = false
  let fpsEma = 60
  let last = performance.now()

  // screen-lifecycle: hidden / frozen / backgrounded tabs suspend the whole
  // simulation and the audio graph; coming back resumes both exactly once.
  const lifecycle = new ScreenLifecycle({
    onPause: () => {
      pauseHint.hidden = false
      void audio?.suspend()
    },
    onResume: () => {
      pauseHint.hidden = true
      last = performance.now()
      void audio?.resume()
    },
  })

  const endGame = (message: string): void => {
    over = true
    overlayText.textContent = message
    overlayButton.textContent = 'Play again'
    overlay.hidden = false
    overlayButton.onclick = () => location.reload()
    void wakeLock.release()
    void pointerLock.exit()
  }

  const advanceSearch = (enemy: Enemy): void => {
    if (enemy.busy || enemy.search === undefined) return
    enemy.busy = true
    void enemy.search.next().then(step => {
      enemy.busy = false
      if (step.done) {
        enemy.waypoints = step.value.slice(1)
        enemy.search = undefined
      }
    })
  }

  const frame = (now: number): void => {
    // input-manager samples the gamepads and commits keyboard/pointer edges.
    input.update(now)
    if (!over && input.isJustPressed('pause')) {
      if (lifecycle.isPaused) lifecycle.resume()
      else lifecycle.pause()
    }

    // Clamp both ends: tab-switch spikes can't eat the simulation and
    // same-millisecond frames must never feed `step` a zero delta.
    const dt = Math.min(0.05, Math.max(1 / 1000, (now - last) / 1000))
    last = now
    fpsEma += (1 / Math.max(dt, 1e-4) - fpsEma) * 0.05
    fpsEl.textContent = String(Math.round(fpsEma))

    if (!over && !lifecycle.isPaused) {
      // player movement with wall checks: one action layer over keyboard,
      // gamepad stick/d-pad and (optionally) pointer-lock relative movement.
      const pos = positionOf(player)
      const move = input.getVector('move-x', 'move-y') // reused object, zero-GC
      let dx = move.x
      let dy = move.y
      if (settings.mouseDrive && pointerLock.isLocked) {
        const mouse = pointerLock.consumeMovement() // reused object, zero-GC
        const mouseLength = Math.hypot(mouse.x, mouse.y)
        if (mouseLength > 0) {
          dx += mouse.x / mouseLength
          dy += mouse.y / mouseLength
        }
      }
      if (dx !== 0 || dy !== 0) {
        const length = Math.hypot(dx, dy)
        const next: XY = {
          x: pos.x + (dx / length) * PLAYER_SPEED * dt,
          y: pos.y + (dy / length) * PLAYER_SPEED * dt,
        }
        const cell = toCell(next)
        if (passable(cell.x, cell.y)) Position.write(player, next)
      }
      // web-audio-engine: the listener rides the player, so the ambient drone
      // pans and attenuates with real arena distance (no per-frame allocation).
      audio?.setListenerPosition(posStore[player * 2], posStore[player * 2 + 1], 0)
      iframes = Math.max(0, iframes - dt)

      // async-pathfinder: one slice per chaser per frame, staggered repaths
      const goal = toCell(positionOf(player))
      for (const enemy of enemies) {
        enemy.repathIn -= dt
        if (enemy.repathIn <= 0 && enemy.search === undefined) {
          enemy.repathIn = 0.8
          const from = toCell(positionOf(enemy.entity))
          enemy.search = findPath(
            { start: from, goal, width: level.width, height: level.height, passable },
            { maxExpansionsPerSlice: 64 },
          )
        }
        advanceSearch(enemy)
        const target = enemy.waypoints[0]
        if (target !== undefined) {
          const center = cellCenter(target)
          const current = positionOf(enemy.entity)
          const vx = center.x - current.x
          const vy = center.y - current.y
          const dist = Math.hypot(vx, vy)
          if (dist < 4) {
            enemy.waypoints.shift()
          } else {
            const speed = ENEMY_SPEEDS[settings.difficulty]
            Position.write(enemy.entity, {
              x: current.x + (vx / dist) * speed * dt,
              y: current.y + (vy / dist) * speed * dt,
            })
          }
        }
      }

      // typed-spatial-hash: pickups and hits around the player
      grid.clear()
      for (const orb of orbs) {
        if (!orb.taken)
          grid.insert(orb.entity, posStore[orb.entity * 2], posStore[orb.entity * 2 + 1])
      }
      for (const enemy of enemies) {
        grid.insert(enemy.entity, posStore[enemy.entity * 2], posStore[enemy.entity * 2 + 1])
      }
      const here = positionOf(player)
      const pickupHits = grid.queryRadius(here.x, here.y, PICKUP_RADIUS)
      const pickupIds = Array.from(pickupHits.ids.slice(0, pickupHits.count))
      for (const id of pickupIds) {
        const orb = orbByEntity.get(id)
        if (orb !== undefined && !orb.taken) {
          orb.taken = true
          Score.write(player, scoreStore[player] + 1)
          blip(880)
          haptics.vibrate(12)
          if (scoreStore[player] >= orbs.length) endGame('You collected every orb — you win!')
        }
      }
      const enemyHits = grid.queryRadius(here.x, here.y, HIT_RADIUS)
      for (let i = 0; i < enemyHits.count; i++) {
        const id = enemyHits.ids[i]
        if (enemyIds.has(id) && iframes <= 0) {
          lives -= 1
          livesEl.textContent = String(Math.max(0, lives))
          blip(140)
          haptics.vibrate([40, 60, 40])
          rumble(240, 0.9, 0.35)
          if (lives <= 0) {
            endGame('Caught! Game over.')
            break
          }
          iframes = IFRAMES_SECONDS
          Position.write(player, spawnPx)
        }
      }

      if (settings.ghost) {
        ghost.push({ state: { x: here.x, y: here.y }, timestamp: now })
      }
      if (settings.meteors) {
        physics.step(dt)
      }
    }

    // --- render ---
    ctx.drawImage(backdrop, 0, 0)
    for (const orb of orbs) {
      if (orb.taken) continue
      const p = positionOf(orb.entity)
      ctx.fillStyle = '#e3b341'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2)
      ctx.fill()
    }
    if (settings.ghost) {
      const echo = ghost.sample(now)
      ctx.fillStyle = 'rgb(56 189 248 / 0.35)'
      ctx.beginPath()
      ctx.arc(echo.x, echo.y, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#f85149'
    for (const enemy of enemies) {
      const p = positionOf(enemy.entity)
      ctx.fillRect(p.x - 8, p.y - 8, 16, 16)
    }
    if (iframes <= 0 || Math.floor(now / 120) % 2 === 0) {
      const p = positionOf(player)
      ctx.fillStyle = '#3fb950'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    if (settings.meteors) {
      const view = physics.getTransformView()
      ctx.fillStyle = 'rgb(230 237 243 / 0.5)'
      for (let i = 0; i < view.bodyCount; i++) {
        const y = view.matrices[i * 16 + 13]
        if (y >= 0 && y <= level.height * CELL) {
          ctx.fillRect(view.matrices[i * 16 + 12], y, 2, 7)
        }
      }
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

void boot()
