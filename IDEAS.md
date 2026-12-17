# Ideas de Paquetes

## Prioridad alta: APIs del navegador

| Paquete | API nativa | Responsabilidad |
|---------|------------|-----------------|
| `input-manager` | Keyboard, Pointer y Gamepad APIs | Unificar dispositivos de entrada mediante acciones y mapas de controles. |
| `web-audio-engine` | Web Audio API | Gestionar fuentes, buses, efectos, espacialización y ciclo de vida del audio. |
| `browser-storage` | IndexedDB, Cache API | Persistencia de partidas, configuraciones y recursos. |
| `fullscreen-manager` | Fullscreen API | Gestionar pantalla completa, cambios de estado y errores. |
| `pointer-lock` | Pointer Lock API | Control del ratón para juegos FPS y experiencias 3D. |
| `haptics` | Vibration API y Gamepad API | Vibración y respuesta háptica en dispositivos compatibles. |
| `screen-lifecycle` | Page Visibility API y Page Lifecycle | Gestionar pausas, reanudaciones y cambios de visibilidad. |
| `wake-lock` | Screen Wake Lock API | Mantener la pantalla activa durante una sesión de juego. |

De estos ocho, comenzaría por input-manager, browser-storage y screen-lifecycle.

Una aclaración sobre el audio: ya tenés audio-synthesis, que se ocupa del diseño de sonido procedural y la música adaptativa. Antes de crear web-audio-engine, comprobaría si ese paquete ya incluye gestión de fuentes, buses y efectos. Si es así, ampliaría el existente en lugar de duplicar funcionalidades.

## Prioridad media: infraestructura reutilizable

Estos paquetes no son necesariamente envoltorios directos de APIs nativas, pero complementan muy bien los que ya tenés.

| Paquete | Responsabilidad |
|---------|-----------------|
| `game-loop` | Ciclo de actualización con delta time, timestep fijo y control de FPS. |
| `game-clock` | Relojes escalables, pausas, temporizadores y tiempo simulado. |
| `random-seed` | Generación aleatoria reproducible para mundos, partidas y pruebas. |
| `game-math` | Vectores, interpolación, curvas y utilidades matemáticas comunes. |
| `collision-query` | Consultas espaciales y detección de colisiones de propósito general. |
| `event-bus` | Comunicación desacoplada entre sistemas del juego. |
| `replay-recorder` | Registro y reproducción de entradas para repeticiones y depuración. |
| `performance-monitor` | Medición de tiempos, memoria disponible y rendimiento. |
| `render-device` | Detección de capacidades y gestión del ciclo de vida de dispositivos gráficos. |
| `game-save` | Serialización versionada de partidas y migración de datos. |

Hay tres casos en los que prestaría especial atención a las posibles duplicaciones:

- collision-query: debería aprovechar typed-spatial-hash cuando resulte apropiado, no implementar otra estructura de particionamiento espacial.
- event-bus: revisaría cómo se relaciona con signal-ecs antes de introducir otro sistema reactivo.
- game-loop: debería poder coordinar worker-terrain, signal-ecs y otros sistemas sin imponer una arquitectura concreta.

El paquete que más te conviene desarrollar: input-manager

Ya tenés gamepad-input, por lo que no crearía otro paquete de gamepad. Construiría sobre él un sistema de entrada de nivel superior.

La separación sería:

```textplain
input-manager/ rename gamepad-input to input-manager
├── InputManager
├── InputAction
├── InputMap
├── InputContext
├── InputDevice
└── adapters/
    ├── keyboard
    ├── pointer
    └── gamepad
```

La idea es que gamepad-input gestione los detalles de los mandos, mientras que input-manager permita definir acciones independientes del dispositivo.

Ej:

```typescript
const input = new InputManager()

input.map('move-left', [
  keyboard('KeyA'),
  keyboard('ArrowLeft'),
  gamepadButton('dpad-left')
])

input.map('jump', [
  keyboard('Space'),
  gamepadButton('south')
])

if (input.isPressed('jump')) {
  player.jump()
}

const movement = input.getAxis('move-x')
player.move(movement)
```

Las funciones del ejemplo son ilustrativas, pero muestran la API que buscaría.

El valor está en poder cambiar de teclado a mando sin modificar la lógica del juego. También permitiría agregar reasignación de controles, zonas muertas para sticks analógicos, contextos de entrada y soporte para múltiples jugadores.

### Otras APIs nativas interesantes que no conviene olvidar

Hay algunas menos evidentes que pueden ser muy útiles para una colección como la tuya.

| Paquete | API nativa | Uso |
|---------|------------|-----|
| `device-capabilities` | WebGL, WebGPU y otras APIs de detección de capacidades | Identificar funcionalidades disponibles y seleccionar rutas de ejecución. |
| `clipboard` | Clipboard API | Copiar códigos de sala, coordenadas o información de partidas. |
| `gamepad-rumble` | `GamepadHapticActuator`, cuando esté disponible | Encapsular la vibración de los mandos compatibles. |
| `screen-orientation` | Screen Orientation API | Adaptar juegos móviles a orientación vertical u horizontal. |
| `network-status` | Network Information API y eventos de conectividad | Detectar cambios de conectividad y ajustar el comportamiento de la aplicación. |
| `pointer-events` | Pointer Events API | Unificar entrada de ratón, lápiz y pantalla táctil. |
| `offscreen-canvas` | OffscreenCanvas | Facilitar el renderizado en workers cuando el entorno lo permita. |
| `webgpu-device` | WebGPU | Gestionar la inicialización, pérdida y recuperación del dispositivo gráfico. |

No todos merecen un paquete independiente. Por ejemplo, pointer-events podría ser parte de input-manager, mientras que webgpu-device podría formar parte de una futura abstracción gráfica.

Además, la detección de capacidades debería ser explícita: una API puede existir y aun así no estar disponible para un contexto concreto.

## Cómo organizaría tu colección

Con los paquetes actuales y estas incorporaciones, los agruparía conceptualmente en cinco áreas.

| Área | Paquetes |
|------|----------|
| **Core** | `game-loop`, `game-clock`, `game-math`, `random-seed`, `event-bus` |
| **Input & Browser** | `gamepad-input`, `input-manager`, `browser-storage`, `fullscreen-manager`, `pointer-lock`, `haptics`, `screen-lifecycle`, `wake-lock` |
| **Rendering & Animation** | `skeletal-gpu`, `webgpu-device`, `device-capabilities` |
| **World & Simulation** | `async-pathfinder`, `typed-spatial-hash`, `wasm-physics-binding`, `worker-terrain`, `signal-ecs` |
| **Audio & Networking** | `audio-synthesis`, `net-interpolator`, `effect-asset-pipeline` |
