# Marx Thespots Edge of Abstracia

Standalone Three.js dreamspace prototype with procedural islands, gravity
fields, momentum-based marble movement, streamed objects, and diagnostic tools.

Edge of Abstracia is an abstract experience where users explore a limitless,
dreamlike hypnagogic expanse through a navigable orb-drone simulation.

## Project map

| File | Responsibility |
| --- | --- |
| `index.html` | Application bootstrap, Three.js scene setup, procedural world runtime, player simulation, camera behavior, and animation loop. It is currently the orchestration layer while the remaining systems are migrated. |
| `config.js` | Shared tuning values: world scale, island/shape streaming, object density, movement speeds, gravity, world limits, and afterimage timing. Change gameplay balance here first. |
| `debug.js` | Debug-only state and visuals: collider wireframes, gravity fields, view cone, orientation trident, player halo, debug readout, and debug toggling. It receives live state through `getState()` and should not own gameplay physics. |
| `styles.css` | HUD, vignette, grain overlay, typography, and responsive layout. Visual presentation changes belong here rather than in the HTML document. |
| `server.js` | Local development server. It maps `/` to `index.html` and supplies MIME types for HTML, CSS, JavaScript, JSON, and assets. |
| `Assets/` | Reusable media loaded by the experience, including the boundary grain texture. |

## Runtime ownership

The current runtime is intentionally conservative:

- World generation and streaming remain in `index.html` so seeded generation,
  collision registration, and view-cone admission stay synchronized.
- Player movement, gravity, collision, and camera behavior remain together until
  they can be extracted behind a shared state object without changing behavior.
- Debug behavior is already isolated in `debug.js`.
- Constants and styling are already isolated in `config.js` and `styles.css`.

This staged approach prevents a refactor from changing procedural randomness or
collision timing accidentally.

## Planned extraction targets

When the next refactor phase begins, use these boundaries:

| Future module | Functions to move there |
| --- | --- |
| `world.js` | Island creation/removal, island bounds, island streaming, overlap resolution, atmosphere, stars, ribbons, and autonomous marbles. |
| `objects.js` | Shape/drifter factories, shape chunks, object streaming, fade behavior, and object disposal. |
| `player.js` | Marble state, input intent, momentum, jump/flight behavior, afterimages, and boundary respawn. |
| `physics.js` | Gravity-field selection, gravity orientation, polygon/cone math, shape collision, island collision, and object collision. |
| `camera.js` | Orbit camera, first-person camera, free camera, camera collision, zoom, and gravity-exit easing. |

Each future module should receive a shared context object rather than importing
another system's private variables. This keeps dependencies one-directional and
avoids circular imports.

## Important invariants

1. Seeded island preview calculations must consume random values in exactly the
   same order as island creation, or streaming bounds will not match generated
   geometry.
2. Visible island geometry and its collider must share the same local dimensions,
   orientation, top, and bottom values.
3. Rendering visibility, streaming admission, and collision enablement are
   separate decisions; changing one must not silently change the others.
4. Debug tools may inspect simulation state, but should not mutate gameplay state
   except through an explicit user-facing toggle.

## Local development

From this folder:

```powershell
node server.js
```

Then open <http://127.0.0.1:4173>.

The project uses native browser ES modules and the Three.js import map, so no
build step is required.
