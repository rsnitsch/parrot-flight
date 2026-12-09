# Implementation Plan: Delta 003 — Landing, Ground Walking & Branch Perching

## Goal Description

Allow the bird to transition smoothly from flight into landing on dry terrain or perching on tree branches (giant tree
limbs and upper limbs of rainforest trees), walk/hop along the ground, look around while perched, drink from the river
shoreline while grounded, and take off cleanly back into flight at any time.

```mermaid
stateDiagram-v2
    [*] --> flying
    flying --> perched : Perch spot in range (<= 3.0m) + Land pressed
    flying --> walking : Dry ground (< 2.5m) + Land pressed or gentle low-speed approach
    walking --> flying : Flap (A / RT / Space) — immediate takeoff boost
    perched --> flying : Flap (A / RT / Space) — immediate takeoff boost
```

## Proposed Changes

### 1. Input Controls (`src/input/`)

Keep `src/input/` strictly free of `THREE` imports. Add the dedicated Land control (Xbox `B` / `LT`; Keyboard `C` /
`Shift`) and an un-inverted forward movement axis for ground walking.

#### [MODIFY] `src/input/InputTypes.ts`

- Add `triggerLT: number` to `RawGamepadSnapshot`.
- Add `landHeld: boolean` to `RawKeyboardSnapshot`.
- Add the following fields to `FlightInputState`:
  - `moveForward: number` — un-inverted vertical left-stick axis (`+1` up/W/ArrowUp, `-1` down/S/ArrowDown) so ground
    walking is unaffected by `invertY`.
  - `landPressed: boolean` — true while Xbox `B`, `LT >= triggerThreshold`, `C`, or `Shift` is held.
  - `landJustPressed: boolean` — rising edge for triggering landing/perching.
- Add `buttonB: boolean` and `triggerLT: number` to `InputDebugData`.

#### [MODIFY] `src/input/GamepadReader.ts`

- Add `TRIGGER_LT: 6` to `XBOX_MAPPING` (W3C Gamepad API standard mapping).
- Populate and reset `this.snapshot.triggerLT = buttons[XBOX_MAPPING.TRIGGER_LT]?.value ?? 0`.

#### [MODIFY] `src/input/KeyboardReader.ts`

- Track `landHeld = this.isDown('KeyC') || this.isDown('ShiftLeft') || this.isDown('ShiftRight')` in `poll()` and
  include `landHeld` in `anyActive`.

#### [MODIFY] `src/input/InputManager.ts`

- Apply `applyTriggerThreshold(gp.triggerLT, this.config.triggerThreshold)` alongside `triggerRT`.
- Include `ltResult.pressed` in `gamepadHasActivity`.
- Compute `landPressed = gp.buttonB || ltResult.pressed || kb.landHeld` and rising-edge `landJustPressed` using
  `prevLandPressed`.
- Populate `state.moveForward = -leftFiltered.y`, `state.landPressed`, `state.landJustPressed`, and debug fields.
- Because menu input is only routed while `BirdSelectMenu` is open, Xbox `B` cleanly serves as menu cancel when paused
  and Land while playing.

______________________________________________________________________

### 2. Pure Locomotion State Machine & Physics (`src/flightPhysics/`)

Keep all locomotion, landing, walking, perching, and takeoff logic strictly free of `THREE` imports and allocation-free
at 60 Hz.

#### [MODIFY] `src/flightPhysics/FlightState.ts`

- Add `export type LocomotionMode = 'flying' | 'walking' | 'perched';`.
- Add `export type LandingPromptKind = 'none' | 'ground' | 'perch';`.
- Add `export interface PerchSpot`:
  - `id: number`, `x: number`, `y: number`, `z: number`, `radius: number`, `branchYaw: number`,
    `kind: 'giant_branch' | 'rainforest_limb'`.
- Extend `FlightState` with:
  - `mode: LocomotionMode` (initialized to `'flying'`).
  - `groundSpeed: number` (current horizontal walking speed in m/s for hop animation).
  - `activePerch: PerchSpot | null` (currently occupied branch spot when `'perched'`).
  - `nearbyPrompt: LandingPromptKind` (whether a valid perch or ground spot is currently in range).
  - `headLookYaw: number` and `headLookPitch: number` (subtle look-around offsets while perched).
  - `landedThisStep: boolean` (true on the single tick of landing/perching for audio cues).
  - `tookOffThisStep: boolean` (true on the single tick of takeoff).

#### [NEW] `src/flightPhysics/LocomotionController.ts`

- Define `LocomotionConfig` and `DEFAULT_LOCOMOTION_CONFIG`:
  - `groundLandingHeight = 2.5` (meters above dry terrain).
  - `gentleApproachHeight = 1.25` (meters) and `gentleApproachMaxSpeedFactor = 1.08` (of `effectiveMinSpeed`) for
    hands-free gentle low-speed touchdown without interfering with normal low cruise skimming.
  - `groundStandHeight = 0.42` (bird body center height above terrain while standing).
  - `walkSpeed = 4.2`, `walkBackwardSpeed = 2.0`, `walkTurnRate = 2.8` (rad/s).
  - `perchSearchRadius = 3.0` (meters), `perchTurnRate = 2.4` (rad/s), `perchMagnetizeRate = 12.0` (1/s).
  - `takeoffLiftBoost = 6.8`, `takeoffPitchRad = 0.24`, `takeoffSpeedFactor = 0.88`.
- Define `WorldLocomotionQuery` extending `WorldCollisionQuery` with:
  - `queryPerches(x: number, z: number, radius: number, out: PerchSpot[]): number`.
- Pre-allocated scratch buffers (`perchBuffer: PerchSpot[]`, `obstacleBuffer: TreeCollider[]`) for zero GC allocations.
- Implement `step(state, input, flightDynamics, collisionResolver, world, dt, performanceScale)`:
  - **When `state.mode === 'flying'`**:
    1. Query nearby perches (`<= 3.0m` 3D distance, preferring closest) and check dry-ground landing eligibility
       (`!world.isWaterAt(x, z)` and `heightAboveGround < 2.5m`). Update `state.nearbyPrompt` (`'perch'` takes priority
       over `'ground'`).
    2. **Air-brake assist**: When `input.landPressed` is held near a perch or within `5.0m` of dry ground, gently damp
       excess speed toward `effectiveMinSpeed` so lining up a landing feels easy and kid-friendly.
    3. **Perch transition**: If `nearbyPerch !== null` and (`input.landJustPressed` or `input.landPressed`), transition
       immediately to `mode = 'perched'`, set `activePerch = nearbyPerch`, clear `verticalBoost = 0` and
       `bounceGraceTimer = 0`, set `landedThisStep = true`, and skip `CollisionResolver` so the tree soft-bounce never
       fires.
    4. **Ground landing transition**: Else if dry ground is in range (`< 2.5m`) and (`input.landJustPressed`,
       `input.landPressed`, or gentle low-speed approach), transition to `mode = 'walking'`, set
       `landedThisStep = true`, and skip the ground soft-bounce.
    5. Otherwise run normal `flightDynamics.step(...)` + `collisionResolver.resolve(...)`.
  - **When `state.mode === 'walking'`**:
    1. Snapshot previous transform for smooth render interpolation.
    2. **Takeoff check**: If `input.flapJustPressed`, transition immediately to `mode = 'flying'` with upward takeoff
       boost, climb pitch, forward takeoff speed, `flappedThisStep = true`, `tookOffThisStep = true` (always allowed
       regardless of low-fitness flap cooldown so the player can never get stuck).
    3. Level `pitch -> 0` and `roll -> 0` smoothly (`1 - Math.exp(-10 * dt)`).
    4. Turn yaw with `input.steer` and translate horizontally along heading with `input.moveForward`.
    5. **Water shoreline guard**: If the next `(x, z)` lies over water (`world.isWaterAt(nextX, nextZ)`), block the
       waterward component so the bird stays on dry shore right at the water's edge.
    6. **Gentle trunk & boulder blocking**: Query nearby obstacles and push `(x, z)` horizontally outside `trunkRadius +
       birdRadius` (and ground-level boulder radii) with zero upward bounce and zero pitch/roll kick.
    7. Clamp `(x, z)` to `arenaHalfExtent` and smoothly settle `position.y` onto `terrainY + groundStandHeight`.
    8. Update `state.groundSpeed`, `state.speed = 0`, `state.isDiving = false`, `state.isGliding = false`.
  - **When `state.mode === 'perched'`**:
    1. Snapshot previous transform.
    2. **Takeoff check**: If `input.flapJustPressed` (or `activePerch === null` defensive guard), launch immediately
       into `'flying'` with takeoff boost and clear `activePerch = null`.
    3. Smoothly magnetize `position` to `(activePerch.x, activePerch.y, activePerch.z)` using `1 - Math.exp(-12 * dt)`
       and snap once within `0.01m`.
    4. Level `pitch -> 0` and `roll -> 0` smoothly.
    5. Left Stick turns the bird smoothly around on the branch (`yaw -= steer * perchTurnRate * dt`) and adjusts subtle
       `headLookPitch` from `moveForward`.
    6. Keep `state.speed = 0`, `state.groundSpeed = 0`, `state.velocity = {0, 0, 0}`, and bypass `CollisionResolver`.

#### [MODIFY] `src/flightPhysics/SurvivalSystem.ts`

- Add optional `isNearShoreline?: boolean` to `SurvivalStepInput` (default `false`, preserving backwards compatibility).
- Update `canDrink` to `(input.isOverWater && input.heightAboveWater <= cfg.maxDrinkAltitude) ||
  Boolean(input.isNearShoreline)` so standing near the river shoreline while grounded refills Thirst smoothly.

______________________________________________________________________

### 3. Perchable Tree Branches & Spatial Index (`src/world/`)

#### [MODIFY] `src/world/InstancedFoliage.ts`

- Add `PerchSpatialGrid` (same 24m 2D spatial hash pattern as `SpatialGrid`) with allocation-free
  `query9Cells(x, z, radius, out: PerchSpot[]): number`.
- Expose `public readonly perchSpots: PerchSpot[] = []` and `public queryPerches(x, z, radius, out): number`.
- **Giant trees (`buildGiantTrees`)**:
  - For each of the 4 visible limbs (`LIMBS_PER_TREE = 4`), register 2 `PerchSpot` entries along the clear outer span
    (`t = 0.54` and `t = 0.80`), positioned on the top surface of the tapered branch
    (`startY + limbRise * t + branchRadiusAtT + 0.34`, `radius = 3.0`), completely clear of both the giant trunk
    cylinder and the canopy ellipsoid.
- **Rainforest trees (`buildRainforestTrees`)**:
  - Add 2 visible tapered upper limbs merged directly into `trunkGeo` (0 extra draw calls!), emerging around
    `y = 0.64..0.70` of unit trunk height and angled slightly upward (`~10°`) outside the trunk radius and safely below
    the canopy collider bottom.
  - For each placed rainforest tree, compute the world-space outer perch point on its primary upper limb (applying
    `p.rotY`, `p.trunkScaleXZ`, `p.trunkH`) and register a `PerchSpot` (`kind: 'rainforest_limb'`, `radius = 3.0`) in
    `perchSpots` and `perchGrid`.

______________________________________________________________________

### 4. Folded-Wing, Idle & Hop Animations (`src/entities/birds/`)

#### [MODIFY] `src/entities/birds/ProceduralBird.ts`

- Expose `headGroup: THREE.Group` and `feet: [THREE.Mesh, THREE.Mesh]` on `BirdRigJoints` so `WingAnimator` can drive
  subtle idle head movement, perched look-around, and tiny alternating foot steps while walking.

#### [MODIFY] `src/entities/birds/WingAnimator.ts`

- Add smooth `foldBlend` (`0` = flying, `1` = grounded/perched), `idleTime`, `hopPhase`, and
  `idleHeadYaw`/`idleHeadPitch` state.
- **Folded-wing pose (`foldBlend -> 1`)**:
  - Sweep shoulders back along `+Z` (`rotation.y = ±1.34 rad`) and tuck them neatly down against the torso flanks
    (`rotation.z`), while folding `outerPivot` inward and subtly compacting its X scale (`lerp(1, 0.56, foldBlend)`) so
    all 5 species tuck cleanly without clipping or protruding wings.
  - On takeoff (`mode === 'flying'`), blend `foldBlend -> 0` briskly (`rate = 15/s`) so wings unfold smoothly into the
    takeoff downstroke.
- **Idle breathing & head/tail animation**:
  - Gentle breathing bob on `bodyRoot.position.y`.
  - Periodic organic head turns/tilts on `headGroup` (blended with `state.headLookPitch` while perched).
  - Relaxed downward tail angle (`tailPivot.rotation.x`) with subtle idle sway and closed tail fan.
- **Ground hop/waddle animation (`mode === 'walking'`)**:
  - When `state.groundSpeed > 0.12`, advance `hopPhase` proportionally to `groundSpeed` and apply a playful vertical
    hop arc (`Math.abs(Math.sin(hopPhase))`), subtle side-to-side waddle roll (`bodyRoot.rotation.z`), slight forward
    bob pitch, and alternating small foot-lift motions on `joints.feet`.

______________________________________________________________________

### 5. Follow Camera, Hitbox Debug, HUD & Audio (`src/engine/`, `src/ui/`)

#### [MODIFY] `src/engine/FollowCamera.ts`

- Add a smoothed `closeBlend` (`0` = flying, `1` = walking/perched) damped smoothly (`rate = 4.5/s`).
- Pull camera closer when grounded/perched:
  - Flying: `followDistance` (`8.6m`) + speed offset.
  - Walking: `~5.4m` trailing distance, reduced `lookAheadDistance` (`0.7m`).
  - Perched: `~4.8m` distance, zero `lookAheadDistance` so the bird stays centered.
- Update `updateOrbit(orbitX, orbitY, dt, autoRecenter = true)`:
  - When `state.mode === 'perched'`, pass `autoRecenter = false` and allow full unrestricted horizontal orbit around
    the perched bird with the Right Stick; smoothly resume auto-recentering upon takeoff.

#### [MODIFY] `src/engine/HitboxDebugRenderer.ts`

- Accept `perchSpots: readonly PerchSpot[]` in constructor.
- Render all perch detection volumes via 1 additional `THREE.InstancedMesh` (magenta wireframe spheres `#d946ef`,
  opacity `0.45`, scaled to `spot.radius`), hidden by default (0 draw calls when off).

#### [MODIFY] `src/ui/HudOverlay.ts`

- Add a subtle centered action prompt pill above the bottom controls hint bar:
  - While `'flying'` and `nearbyPrompt === 'perch'`: `"Press B / LT to Perch"` (gamepad) or
    `"Press C / Shift to Perch"` (keyboard).
  - While `'flying'` and `nearbyPrompt === 'ground'`: `"Press B / LT to Land"` (gamepad) or
    `"Press C / Shift to Land"` (keyboard).
  - While `'walking'` or `'perched'`: `"Press A / RT to Take Off"` (gamepad) or `"Press Space to Take Off"` (keyboard).
  - Hidden smoothly (`opacity: 0`) when no prompt applies.
- Cache `lastPromptText` to guarantee zero DOM writes when unchanged.
- Update bottom `controls-hint` text to include `B / LT Land` (Xbox) and `C / Shift Land` (Keyboard).

#### [MODIFY] `src/engine/AudioSystem.ts`

- Add `playLand(kind: 'ground' | 'perch')` with a gentle procedural touchdown sound (soft cushioned grass/sand pat for
  ground; crisp light wooden twig tap for branch perch).
- When `speedNorm === 0` (grounded/perched), fade the flight airflow wind bed down to near-silent while keeping the
  warm jungle breeze and distant bird chirps active.

#### [MODIFY] `src/main.ts`

- Extend `worldCollision` adapter to implement `WorldLocomotionQuery` (`queryPerches: (x, z, r, out) =>
  foliage.queryPerches(x, z, r, out)`).
- Instantiate `locomotionController = new LocomotionController({ birdRadius: BIRD_COLLIDER_RADIUS })`.
- Pass `foliage.perchSpots` into `HitboxDebugRenderer`.
- In `onFixedUpdate`:
  - Delegate step execution to `locomotionController.step(...)` instead of calling `flightDynamics.step` +
    `collisionResolver.resolve` directly.
  - Set `survivalStepInput.isNearShoreline = flightState.mode === 'walking' &&
    terrain.getSignedShoreDistance(flightState.position.x, flightState.position.z) <= 3.5`.
  - Play `audio.playLand(...)` when `flightState.landedThisStep` is true, and suppress exhausted-flap warnings during
    ground/perch takeoff.
  - Pass `autoRecenter = flightState.mode !== 'perched'` to `followCamera.updateOrbit(...)`.
  - Compute `speedNorm = 0` when `flightState.mode !== 'flying'` for calm grounded/perched ambience.
- In `onRender`, pass `flightState.mode` and `flightState.nearbyPrompt` to `hudOverlay.update(...)`.

______________________________________________________________________

### 6. Unit Tests (`src/flightPhysics/__tests__/`)

#### [NEW] `src/flightPhysics/__tests__/LocomotionController.test.ts`

- **Ground landing & walking**:
  - Flying within `< 2.5m` of dry terrain with `landPressed` transitions `'flying' -> 'walking'`, bypasses soft bounce,
    levels pitch and roll to `0`, and settles onto `groundHeight + groundStandHeight`.
  - Flying over water with `landPressed` never lands on water (still triggers water bounce / stays `'flying'`).
  - While `'walking'`, `moveForward` and `steer` move and rotate the bird smoothly along sloped terrain.
  - Walking into a tree trunk blocks movement gently in XZ without bouncing into the air or changing mode.
  - Walking toward river water stops cleanly at the dry shoreline.
- **Branch perching**:
  - Flying within `3.0m` of a `PerchSpot` sets `nearbyPrompt = 'perch'`, and pressing Land transitions
    `'flying' -> 'perched'` without triggering tree soft-bounce.
  - While `'perched'`, bird magnetizes and stays anchored to the branch; Left Stick rotates yaw without leaving the
    branch.
- **Takeoff & state invariants**:
  - Pressing Flap (`flapJustPressed`) from `'walking'` or `'perched'` immediately transitions back to `'flying'` with
    positive upward boost and forward speed (even at low `performanceScale = 0.65`).
  - Repeated rapid transitions (`flying -> walking -> flying -> perched -> flying`) never produce `NaN`, stuck states,
    or invalid `activePerch` references.

#### [MODIFY] `src/flightPhysics/__tests__/SurvivalSystem.test.ts`

- Add a test verifying `isNearShoreline: true` refills Thirst and sets `isDrinking = true` even when `isOverWater` is
  `false`.

## Verification Plan

### Automated Tests

```bash
npm run typecheck
npm run test
npm run build
```

### Manual Verification

- Fly close to dry ground (`< 2.5m`) and verify the HUD prompt appears; press `B` / `LT` (or `C` / `Shift`) to land
  smoothly without bouncing, walk/hop around with Left Stick / WASD, confirm tree trunks block gently, and take off
  cleanly with `A` / `RT` / `Space`.
- Fly toward a giant tree branch or upper rainforest tree limb; verify the perch prompt appears, press Land to
  magnetize onto the branch without triggering tree bounce, turn with Left Stick, orbit freely with Right Stick, and
  take off cleanly.
- Toggle Hitboxes (`H` / `X`) and verify magenta perch volume spheres appear accurately on giant tree branches and
  rainforest upper limbs.
- Verify wings fold neatly against the torso when grounded/perched (across species including Macaw, Toucan, and
  Cockatoo), hop/waddle plays while walking, camera pulls closer smoothly, and standing by the river shoreline refills
  Thirst with the water-sip audio cue.
