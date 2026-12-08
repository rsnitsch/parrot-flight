# Implementation Plan — Delta 001: Spix's Macaw, Larger World, Giant Trees & Bananas

## Goal Description

Expand the Tropical Jungle world in size and verticality, introduce **Spix's Macaw** (`spix_macaw`, "Rio"-style sky-blue
parrot) as a 5th playable bird, add **giant emergent jungle trees** (`26m–42m` tall with buttress roots, 3–4 visible
limbs, and multi-lobed canopies), and add **procedural bananas** as a distinct collectible placed near giant tree
branches and palm crowns — all while preserving strict module boundaries (`src/input/` and `src/flightPhysics/` free of
`THREE`), zero-allocation 60 Hz hot loops, and `< 45` total draw calls at 60 FPS (1080p Chrome).

______________________________________________________________________

## Proposed Changes

### 1. New Playable Bird: Spix's Macaw (`spix_macaw`)

#### [MODIFY] `src/entities/birds/BirdSpecies.ts`

- Extend `BirdSpeciesId` to `'hyacinth_macaw' | 'spix_macaw' | 'macaw' | 'toucan' | 'cockatoo'`.
- Add optional `headColor?: string` to `BirdPalette` so Spix's Macaw can render a paler blue-grey head and neck distinct
  from its bright sky-blue/turquoise torso and wings.
- Add `SPIX_MACAW_CONFIG`:
  - **Visuals:** `bodyPrimary: '#22a7e5'`, `bodySecondary: '#5fd0f5'`, `headColor: '#9fb8cc'`, `wingInner: '#0ea5e9'`,
    `wingBand: '#38bdf8'`, `wingPrimary: '#0369a1'`, `cheekPatch: '#cbd5e1'` (pale grey bare facial skin, no yellow
    rings), `beakUpper: '#1e293b'`, `beakLower: '#0f172a'`, `scale: 0.92`.
  - **Flight Feel:** Agile & lively (`speedMultiplier: 1.02`, `turnMultiplier: 1.24`, `flapLiftMultiplier: 1.16`,
    `glideStabilityMultiplier: 1.02`), lively wingbeat cadence (`cruiseBeatSpeed: 7.9`, `flapStrokeSpeed: 17.8`).
  - **UI Stats:** `{ speed: 4, agility: 5, glide: 3 }`.
- Register `SPIX_MACAW_CONFIG` in `BIRD_SPECIES_LIST` (right after `HYACINTH_MACAW_CONFIG`) and `SPECIES_REGISTRY`.

#### [MODIFY] `src/entities/birds/ProceduralBird.ts`

- Use `pal.headColor` (when defined) for the head, neck, and crown material so Spix's Macaw has a distinct paler
  blue-grey head.
- In `buildFaceAndEyes`: add a `spix_macaw` branch rendering pale grey bare facial skin patches around the eyes (no
  golden torus rings).
- In `buildParrotBeak`: use a sleeker `beakScale = 0.94` for `spix_macaw` with no yellow lower-beak lappet.
- In `buildTailFan`: include `spix_macaw` in the long graduated Macaw tail with pointed tips.

#### [MODIFY] `src/ui/BirdSelectMenu.ts`

- Update the species grid container from `max-width: 980px` / `repeat(4, minmax(0, 1fr))` to `max-width: 1180px` /
  `grid-template-columns: repeat(auto-fit, minmax(185px, 1fr))` and tighten card padding slightly (`10px 11px`) so all 5
  bird cards fit cleanly in one row on 1080p and wrap gracefully on smaller viewports without horizontal overflow.

______________________________________________________________________

### 2. Larger Map, View Range & Atmosphere

#### [MODIFY] `src/world/BiomeDefinition.ts`

- Add `giantTreeCount: number` to `BiomeFoliageConfig`.
- Add `bananaCount: number` to `BiomeCollectiblesConfig`.

#### [MODIFY] `src/world/JungleBiome.ts`

- Double world dimensions:
  - `worldSize: 860` → `1720`
  - `segments: 128` → `192`
  - `playableHalfExtent: 425` → `850`
  - `softBoundaryStart: 421` → `838`
- Adjust fog for distant hills without hiding the horizon:
  - `fogDensity: 0.0019` → `0.0011`
- Scale foliage and collectibles proportionally:
  - `rainforestTreeCount: 560` → `1350`
  - `palmTreeCount: 190` → `420`
  - `bushCount: 720` → `1600`
  - `rockCount: 240` → `520`
  - `giantTreeCount: 48`
  - `riverRingCount: 16` → `26`
  - `valleyRingCount: 12` → `18`
  - `fruitCount: 36` → `54`
  - `bananaCount: 28`

#### [MODIFY] `src/world/JungleTerrain.ts`

- Scale `createTerrainDetailTexture` repeat from `72` to `144` to preserve ground texture crispness on the 2× terrain.
- Scale perimeter rim transition (`smoothstep(this.halfSize - 190, this.halfSize - 15, radialDist)`).

#### [MODIFY] `src/world/RiverWater.ts`

- Increase `lengthSegments` from `128` to `256` and scale water texture V-repeats (`40` and `60`) so the 2× longer river
  stays smooth and unstretched (still 1 draw call).

#### [MODIFY] `src/world/Atmosphere.ts`

- Increase `skyDome` radius from `760` to `1650` so the sky dome encompasses the expanded world.

#### [MODIFY] `src/main.ts`

- Increase `PerspectiveCamera` far plane from `980` to `1900`.
- Increase `maxAltitude` from `118` to `145` for comfortable soaring above `42m` giant trees on hilltops.

______________________________________________________________________

### 3. Giant Emergent Trees (Riesenbäume)

#### [MODIFY] `src/world/InstancedFoliage.ts`

- Increase default `SPATIAL_CELL_SIZE` from `16` to `24` so 9-cell broadphase queries comfortably cover giant tree
  canopies (`crownRadius` up to `~14m`) across cell boundaries.
- Expose `giantTreeAnchors` (world positions of upper limbs) and `palmCrownAnchors` (world positions of palm crowns) for
  `CollectiblesManager` banana placement.
- Add `buildGiantTrees(biome, terrain, rng, groveNoise)` using **2 `THREE.InstancedMesh`es** (2 draw calls total):
  1. **Trunk + Buttress Roots + Limbs (`giantTrunkGeo`):**
     - Thick tapered central trunk (`height: 26m–42m`).
     - 5 wide flared buttress root fins around the base.
     - **4 distinct thick horizontal/angled limbs** extending from the upper trunk (`62%–84%` height) outward at
       `40°–58°`, clearly visible beneath the canopy.
  1. **Broad Multi-Lobed Canopy (`giantCrownGeo`):**
     - 6 flattened icosahedron lobes (central wide dome + upper crown + 4 outer lobes over the limb tips).
- Register each giant tree's thick trunk cylinder and oblate canopy ellipsoid into `treeColliders`, `allColliders`, and
  `spatialGrid` so `CollisionResolver` handles them seamlessly without modifying `src/flightPhysics/`.

______________________________________________________________________

### 4. Procedural Bananas

#### [MODIFY] `src/entities/CollectiblesManager.ts`

- Extend `CollectibleKind` to `'ring' | 'fruit' | 'banana'`.
- Extend `CollectibleScoreState` with `bananasCollected: number` and `totalBananas: number`.
- Scale ring route spans (`riverRingCount` to `zEnd = -720`, `valleyRingCount` ellipse to `380m × 480m`) and fruit
  placement radius (`playableHalfExtent - 110`) to match the doubled world.
- Build procedural curved yellow banana geometry (`buildBananaGeometry()`): a 3-banana curved bunch built from
  `THREE.TubeGeometry` along `QuadraticBezierCurve3` arcs with vertex-colored sunny yellow body (`#ffe135`) and dark
  brown stem/tips (`#4a3219`), rendered via **1 `THREE.InstancedMesh`** (1 draw call).
- Add `generateBananaPlacements()`:
  - ~60% placed near **giant tree branches** (`foliage.giantTreeAnchors`).
  - ~40% placed near **palm crowns** (`foliage.palmCrownAnchors`).
- Include bananas in swept pickup detection, pop-shrink animation, yellow sparkle burst particles, and
  `readDebugHitbox()`.

#### [MODIFY] `src/ui/HudOverlay.ts`

- Add a **Bananas** counter pill with a curved yellow banana SVG icon alongside Rings and Fruits.
- Add pop animation and `+1 Jungle Banana!` toast on banana pickup, and include bananas in the `allDone` completion
  check.

#### [MODIFY] `src/engine/HitboxDebugRenderer.ts`

- Color banana debug pickup spheres bright yellow (`#ffe135`).

______________________________________________________________________

### 5. Draw Call Budget Check

| Category                                                                        | Draw Calls                           |
| ------------------------------------------------------------------------------- | ------------------------------------ |
| Terrain + River Water + Sky Dome                                                | 3                                    |
| Instanced Foliage (Rainforest 2, Palms 2, Bushes 1, Rocks 1, **Giant Trees 2**) | 8                                    |
| Collectibles (Rings 1, Fruits 2, **Bananas 1**, Burst FX 1)                     | 5                                    |
| Playable Bird                                                                   | ~15–18                               |
| **Total**                                                                       | **~31–34** (well below `< 45` limit) |

______________________________________________________________________

## Verification Plan

### Automated Tests

Update and expand Vitest suites:

- `src/entities/__tests__/BirdSpecies.test.ts`: verify 5 playable species including `spix_macaw`, distinct flight
  modifiers, scale `0.92`, and valid `FlightConfig`.
- `src/world/__tests__/JungleTerrain.test.ts`: verify `1720m` world bounds, giant tree placement & colliders, banana
  spawning & swept pickup counting.

Run all checks:

```bash
npm run typecheck
npm run test
npm run build
```

### Manual Verification

After pushing the feature branch, verify in Chrome (1080p):

1. **Bird Select Menu:** All 5 bird cards display cleanly without overflow; Spix's Macaw is clearly distinct from
   Hyacinth Macaw (bright sky-blue plumage, pale blue-grey head, pale grey facial skin, no yellow eye rings).
1. **World & Giant Trees:** World feels noticeably larger, distant hills remain visible with atmospheric haze, and giant
   `26m–42m` trees with visible limbs tower over the canopy with soft trunk/canopy collision.
1. **Bananas:** Curved yellow bananas spawn near giant tree branches and palm crowns, trigger yellow sparkle bursts +
   HUD updates on pickup.
1. **Performance:** Locked 60 FPS and `< 45` draw calls (verify via `F3` / View debug overlay).
