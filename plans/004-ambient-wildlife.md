# Implementation Plan: Delta 004 — Ambient Wildlife (Flock Birds, Hummingbirds & Jungle Animals)

## Goal Description

Bring the expanded tropical jungle world to life with three distinct layers of procedural ambient wildlife while
maintaining a locked 60 FPS at 1080p in Chrome:

1. **Ambient Flying Birds (Flocks):** 3 flocks of colorful tropical birds (21 birds total) circling gracefully over the
   river valley and around giant tree canopies with smooth looping paths, gentle altitude waves, individually phased
   wingbeats, and subtle turn banking.
2. **Hummingbirds:** 12 iridescent hummingbirds with rapid wingbeats that dart between flowering jungle bushes and
   hover briefly to drink nectar before flitting to the next blossom.
3. **Ground & Riverbank Animals:** 16 charming low-poly procedural animals (6 River Turtles — 3 basking/crawling on
   sandy banks and 3 swimming on the river surface, 6 Jungle Capybaras wandering riverbanks/glades, and 4 Riverbank
   Frogs hopping along the damp grass shore), snapped to the terrain/water surface and completely non-blocking to the
   player.

```mermaid
flowchart LR
    Biome["BiomeDefinition\n(wildlife config)"] --> Manager["AmbientWildlifeManager\n(9 InstancedMeshes)"]
    Foliage["InstancedFoliage\n(+floweringBushAnchors,\n+giantTreeCanopyAnchors)"] --> Manager
    Terrain["JungleTerrain\n(height, normal, shore)"] --> Manager
    Manager --> Sim["WildlifeSimulation\n(pure TS, THREE-free,\nallocation-free)"]
    Geo["WildlifeGeometry\n(procedural merged meshes)"] --> Manager
    Sim -->|"sync transforms\n(scratch Mat4/Quat/Vec3)"| Manager
```

## Architecture & Performance Budget

- **100% Procedural:** All wildlife silhouettes, vertex-color shading, and flowering blossoms are built from Three.js
  primitives merged into static `BufferGeometry` assets.
- **Instanced Rendering Only:** Every repeated wildlife species and articulated wing uses `THREE.InstancedMesh` with
  `frustumCulled = false` (so dynamically moving instances are never culled by a static bounding sphere) and
  `castShadow = false` (zero extra shadow-pass draw calls).
- **Draw Call Budget (+10 draw calls total):**
  - Flowering bush blossoms (`InstancedFoliage`): **1** draw call (~220 flower clusters)
  - Flock birds (21 birds: body + left wing + right wing): **3** draw calls
  - Hummingbirds (12 birds: body + left wing + right wing): **3** draw calls
  - Ground/riverbank animals (6 turtles, 6 capybaras, 4 frogs): **3** draw calls
- **Zero-Allocation Hot Loop:** All scratch `Matrix4`, `Vector3`, `Quaternion`, `Euler`, and `TreeCollider[]` buffers
  are pre-allocated once at construction.
- **Pure Testable Simulation:** All wildlife movement, state machines, terrain snapping, and shoreline avoidance live
  in `src/entities/wildlife/WildlifeSimulation.ts`, strictly free of `THREE` imports for fast Node unit testing.
- **Non-Blocking Guarantee:** No wildlife entity is ever added to `SpatialGrid` or `CollisionResolver`, so the player
  never suffers collision bounces against ambient wildlife. Ground animals optionally apply a gentle avoidance steer
  away from the player when the player walks within `2.2m`.

______________________________________________________________________

## Proposed Changes

### 1. Biome Configuration (`src/world/`)

Add optional wildlife configuration to `BiomeDefinition` so future biomes can customize wildlife counts and palettes
without modifying engine code.

#### [MODIFY] `src/world/BiomeDefinition.ts`

- Add `BiomeWildlifeConfig` interface:
  - `flockCount: number` (default `3`)
  - `birdsPerFlock: number` (default `7`, yielding `21` flock birds)
  - `hummingbirdCount: number` (default `12`)
  - `riverTurtleCount: number` (default `6`)
  - `capybaraCount: number` (default `6`)
  - `frogCount: number` (default `4`)
  - `flockColors: string[]`
  - `hummingbirdColors: string[]`
  - `flowerColors: string[]`
- Add optional `wildlife?: BiomeWildlifeConfig` to `BiomeDefinition`.

#### [MODIFY] `src/world/JungleBiome.ts`

- Populate `wildlife` on `JUNGLE_BIOME`:
  - `flockCount: 3`, `birdsPerFlock: 7` (21 flock birds total)
  - `hummingbirdCount: 12`
  - `riverTurtleCount: 6`, `capybaraCount: 6`, `frogCount: 4` (16 ground/riverbank animals total)
  - Vibrant tropical palettes for `flockColors` (turquoise, coral-orange, golden-yellow, scarlet, sky-blue),
    `hummingbirdColors` (emerald, iridescent teal, ruby-emerald, sapphire-green), and `flowerColors` (hibiscus
    magenta, warm coral, sunny gold, bright pink).

______________________________________________________________________

### 2. World Anchors & Flowering Bushes (`src/world/InstancedFoliage.ts`)

Expose giant tree canopy centers for flock circuits and add colorful flowering blossoms to a subset of jungle bushes
for hummingbirds to visit.

#### [MODIFY] `src/world/InstancedFoliage.ts`

- Add two public readonly anchor arrays:
  - `public readonly giantTreeCanopyAnchors: FoliageAnchor[] = [];` — populated in `buildGiantTrees()` with each giant
    tree's canopy center `(p.x, crownOriginY + p.crownScale * 0.45, p.z)`.
  - `public readonly floweringBushAnchors: FoliageAnchor[] = [];` — populated in `buildBushes()` for ~220 selected
    bushes (biased slightly toward sunny glades and riverbanks within `420m` of spawn so hummingbirds are easy to spot).
- In `buildBushes()`:
  - Build a single merged low-poly tropical blossom cluster geometry (3–4 angled petal-star cups around a bright
    center) and render all ~220 flower clusters via **1 `THREE.InstancedMesh`** with per-instance colors from
    `biome.wildlife?.flowerColors`.
  - Push each blossom's world-space top position `(p.x, p.y + p.s * 0.85, p.z)` into `this.floweringBushAnchors`.

______________________________________________________________________

### 3. Pure Wildlife Simulation (`src/entities/wildlife/WildlifeSimulation.ts`)

Keep this module 100% free of `THREE` imports and strictly allocation-free during stepping.

#### [NEW] `src/entities/wildlife/WildlifeSimulation.ts`

- **World Query Interface (`WildlifeWorldQuery`):**
  - `sampleTerrainHeight(x: number, z: number): number`
  - `sampleTerrainNormal(x: number, z: number, out: Vec3): Vec3`
  - `getRiverCenterX(z: number): number`
  - `getRiverHalfWidth(z: number): number`
  - `getSignedShoreDistance(x: number, z: number): number`
  - `getWaterLevel(): number`
  - `playableHalfExtent: number`
  - `spawnPosition: Vec3`
  - `giantTreeCanopyAnchors: ReadonlyArray<Vec3>`
  - `floweringBushAnchors: ReadonlyArray<Vec3>`
  - `queryObstacles?(x: number, z: number, radius: number, out: TreeCollider[]): number`
- **Flock Birds (`FlockBirdState` + `FlockCircuit`):**
  - Build 3 closed looping circuits:
    - **Flock 0 (River Valley Soarers):** Elliptical/figure-8 loop centered over the central river valley near
      `spawnPosition` (`radiusX ~75m`, `radiusZ ~115m`, altitude `~26–36m` above water) so flocks are immediately
      visible after takeoff.
    - **Flock 1 (Giant Canopy East):** Smooth orbital loop circling a prominent giant tree canopy anchor (`radius ~55m`,
      altitude `canopyY + 8–14m`).
    - **Flock 2 (Giant Canopy West/North):** Smooth orbital loop circling a second distant giant tree canopy anchor
      (`radius ~62m`, altitude `canopyY + 10–16m`).
  - Each of the 7 birds in a flock has a slight longitudinal phase offset, lateral formation offset, vertical offset,
    scale (`0.88–1.15`), individual wingbeat frequency (`4.8–6.0 Hz`), and initial wing phase offset.
  - Per-step update:
    - Evaluate smooth parametric loop position `(x, z)` + gentle multi-harmonic altitude wave `y`.
    - Compute analytical velocity `(vx, vy, vz)` and curvature/yaw-rate to derive:
      - `yaw = Math.atan2(-vx, -vz)` (facing local `-Z`)
      - `pitch = clamp(Math.atan2(vy, horizSpeed), -0.35, 0.35)`
      - `roll = clamp(-yawRate * 0.55, -0.45, 0.45)` (subtle inward banking into turns)
    - Alternate brief gliding glides and active wingbeats (modulating flap amplitude smoothly) with individual phase
      offsets.
- **Hummingbirds (`HummingbirdState`):**
  - Spawn 12 hummingbirds, each assigned a local territory of `3–5` nearby `floweringBushAnchors` (clustering
    deterministically around bushes near the valley and glades; graceful fallback to generated glade points if a test
    world has fewer anchors).
  - State machine: `'hover_drink' | 'darting'`:
    - `'hover_drink'`: hovers `~0.65m` horizontally in front of the target blossom at blossom height `+0.15m`, facing
      the flower, with subtle hover bobbing (`±0.06m`) and a gentle forward sipping pitch oscillation for `2.2–4.2s`.
    - `'darting'`: smoothly interpolates along a slightly arched quadratic Bezier path to the next flower in its
      territory over `0.85–1.55s`, orienting along velocity with slight banking.
  - Wingbeat animation: continuous rapid flutter (`30–36 Hz`, amplitude `~0.95 rad`) throughout both hovering and
    darting.
- **Ground & Riverbank Animals (`GroundAnimalState`):**
  - Three species kinds: `'turtle_bank' | 'turtle_swim' | 'capybara' | 'frog'` (3 + 3 + 6 + 4 = 16 total):
    - **Riverbank Turtles (`turtle_bank`, 3):** Spawned on sandy banks (`signedShoreDistance` in `[1.0, 6.5]`).
      Alternate between sunny basking (`4–9s`) and slow crawling (`0.45 m/s`), steering smoothly away when
      `signedShoreDistance < 0.7` or `> 8.5`. Snapped to `terrain.sampleHeight` with surface normal tilt.
    - **Swimming Turtles (`turtle_swim`, 3):** Spawned inside the river channel near spawn and mid-valley
      (`signedShoreDistance < -2.5`). Glide gently along the river (`0.9–1.25 m/s`) at `waterLevel - 0.04` with subtle
      surface bobbing, smoothly curving back toward `getRiverCenterX(z)` if approaching either bank, and looping cleanly
      before `playableHalfExtent - 60`.
    - **Jungle Capybaras (`capybara`, 6):** Spawned on grassy banks and sunny glades (`signedShoreDistance` in
      `[3.0, 28.0]`, gentle slope). Alternate between grazing idle (`3–7s`, subtle head-bob) and relaxed wandering
      (`1.2–1.55 m/s`, gentle side-to-side waddle). Avoid water (`signedShoreDistance < 2.0`), steep slopes, and tree
      trunks via `queryObstacles`.
    - **Riverbank Frogs (`frog`, 4):** Spawned near the wet grass shoreline (`signedShoreDistance` in `[1.4, 7.5]`).
      Alternate between calm perched idle (`2.5–5.5s`) and short parabolic hops (`0.7–1.1m` distance, `0.38–0.52m` arc
      height over `0.42s`). Pre-validate hop landing point so frogs never hop into deep water (`signedShoreDistance >=
      1.0`).
  - **Gentle Player Avoidance (optional non-blocking nudge):** If `playerPos` is provided and within `2.2m` of a
    wandering land animal, gently bias its wander heading away from the player without blocking or snapping.

______________________________________________________________________

### 4. Procedural Wildlife Geometry & Instanced Renderer (`src/entities/wildlife/`)

#### [NEW] `src/entities/wildlife/WildlifeGeometry.ts`

- Local `mergeColoredParts()` helper supporting per-part RGB vertex colors (so a single `InstancedMesh` can display
  multi-toned features like dark eyes, bright beaks, turtle shell vs. green head/flippers, capybara brown coat vs. dark
  snout/ears, and frog green body vs. pale belly) while still multiplying cleanly with `InstancedMesh.setColorAt()`
  where desired.
- Procedural geometry builders (all facing local `-Z`):
  - `createFlockBirdGeometries()` -> `{ body, leftWing, rightWing }`: streamlined low-poly parrot/tanager body + head +
    curved beak + fanned tail; swept tapered left/right wings pivoted at `(0, 0, 0)`.
  - `createHummingbirdGeometries()` -> `{ body, leftWing, rightWing }`: compact jewel-like teardrop torso, long slender
    needle beak (`-Z`), forked tail, and narrow swept wings pivoted at `(0, 0, 0)`.
  - `createRiverTurtleGeometry()` -> domed hexagonal carapace with subtle rim, extended head with eyes, and 4 angled
    flippers/legs.
  - `createCapybaraGeometry()` -> charming rounded-box torso, characteristic blunt rectangular snout, tiny ears, dark
    eyes, and 4 short legs.
  - `createFrogGeometry()` -> crouched emerald body, raised eye bumps, folded hind legs, and small front legs.

#### [NEW] `src/entities/wildlife/AmbientWildlifeManager.ts`

- Owns `public readonly group = new THREE.Group()` and 9 `THREE.InstancedMesh` instances:
  - `flockBodyMesh`, `flockLeftWingMesh`, `flockRightWingMesh` (count: 21)
  - `hummingbirdBodyMesh`, `hummingbirdLeftWingMesh`, `hummingbirdRightWingMesh` (count: 12)
  - `turtleMesh` (count: 6), `capybaraMesh` (count: 6), `frogMesh` (count: 4)
- Sets `frustumCulled = false`, `castShadow = false`, `receiveShadow = true` on all meshes.
- Pre-allocates all scratch math objects (`mat4`, `wingMat`, `localMat`, `pos`, `quat`, `wingQuat`, `scale`, `euler`,
  `upVec`, `normalVec`, `obstacleBuffer`).
- `update(dt: number, playerPos?: Vec3): void`:
  - Clamps `dt` to `[0, 0.05]`.
  - Calls `stepWildlifeSimulation(this.sim, this.worldQuery, clampedDt, playerPos)`.
  - Syncs all 9 `InstancedMesh` matrices allocation-free and flags `instanceMatrix.needsUpdate = true`.
- `dispose(): void`: disposes all tracked `BufferGeometry` and `Material` instances.

______________________________________________________________________

### 5. Main Loop Integration (`src/main.ts`)

#### [MODIFY] `src/main.ts`

- Instantiate `const wildlife = new AmbientWildlifeManager(biome, terrain, foliage);` right after `collectibles` and add
  `wildlife.group` to `scene`.
- In `onRender`: call `wildlife.update(frameDt, flightState.position);` alongside `riverWater.update(frameDt)` and
  `collectibles.updateVisuals(frameDt)` so ambient wildlife also animates smoothly during the live 3D menu preview.
- In `beforeunload`: call `wildlife.dispose();`.

______________________________________________________________________

### 6. Automated Unit Tests (`src/entities/wildlife/__tests__/`)

#### [NEW] `src/entities/wildlife/__tests__/WildlifeSimulation.test.ts`

- Pure Node Vitest suite using a lightweight mock `WildlifeWorldQuery`:
  1. **Counts & Determinism:** Verifies spawn counts match spec (`18–24` flock birds across `2–3` flocks, hummingbirds
     present, `12–18` ground/riverbank animals) and identical seeds produce identical initial states.
  2. **Flock Motion & Banking:** Steps simulation and verifies flock birds advance continuously along looping paths,
     exhibit altitude variation, bank into turns (`roll !== 0`), and maintain staggered wingbeat phases.
  3. **Hummingbird Behavior:** Verifies rapid wingbeat oscillation and clean transitions between `'hover_drink'` and
     `'darting'` across flowering bush anchors.
  4. **Ground & Riverbank Constraints:** Verifies riverbank turtles, capybaras, and frogs remain snapped to terrain
     height (except during frog hop arcs where `y >= terrainY`) and stay out of deep water (`signedShoreDistance > 0`),
     while swimming turtles remain in the river channel at `waterLevel`.
  5. **Long-Run Stability:** Steps 3,600 frames (60 seconds at 60 Hz) and asserts zero `NaN`/`Infinity` values and all
     wildlife remains within playable world bounds.

______________________________________________________________________

## Verification Plan

### Automated Tests

Run the full verification suite after implementation:

```bash
npm run typecheck
npm run test
npm run build
```

### Manual Verification

1. Start the dev server (`npm run dev`), open in Chrome at 1080p, and press `F3` (or Gamepad View/Select) to open the
   debug overlay.
2. Confirm **60 FPS** is maintained and total draw calls increase by only ~10 (staying well within budget).
3. Take off and fly along the river valley and around giant trees:
   - Verify **3 colorful flocks** are clearly visible soaring with individually phased wingbeats and banking into
     turns.
4. Fly low or land/walk near flowering bushes in sunny glades and along the riverbanks:
   - Verify **Hummingbirds** dart between flowering bushes and hover rapidly to drink nectar.
5. Land on the sandy riverbanks and explore the shore:
   - Verify **River Turtles** bask/crawl on sand and swim on the river surface, **Jungle Capybaras** graze/wander on
     grass/sand, and **Riverbank Frogs** hop along the damp shore without entering deep water.
   - Walk and fly directly through/over wildlife to confirm they are completely non-blocking and never cause harsh
     collision bounces.
