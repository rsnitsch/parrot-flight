# Implementation Plan: Delta 002 — Collectible Regeneration & Hunger/Thirst Dynamics

## Goal Description

Make the jungle infinitely playable by respawning collected golden rings, tropical fruits, and bananas after a cooldown
with a smooth pop-in animation, and introduce a kid-friendly **Hunger & Thirst** simulation that gently slows the bird
when neglected without ever causing a stall or crash.

## Proposed Changes

### 1. Pure Hunger & Thirst Simulation (`src/flightPhysics/`)

Keep all survival logic strictly free of `THREE` imports so it remains unit-testable in Node.

#### [NEW] `src/flightPhysics/SurvivalSystem.ts`

- Define `SurvivalState`, `SurvivalConfig`, `SurvivalStepInput`, and `DEFAULT_SURVIVAL_CONFIG`:
  - `hunger` (`0..100`, starts at `100`) and `thirst` (`0..100`, starts at `100`).
  - `isDrinking: boolean` (true when actively refilling thirst over water).
  - `performanceScale: number` (`0.65..1.0`).
- **Decay rates**:
  - `baseHungerDecayPerSec = 100 / 165` (~2.75 min from `100` to `0`).
  - `baseThirstDecayPerSec = 100 / 155` (~2.58 min from `100` to `0`).
  - Slight extra drain on flap steps (`flapHungerCost = 0.22`, `flapThirstCost = 0.26`).
- **Refilling**:
  - `feed(state, kind: 'fruit' | 'banana')`: `+30` for fruit, `+40` for banana, clamped to `[0, 100]`.
  - River skimming: when `isOverWater && heightAboveWater <= 3.5`, smoothly refill thirst (`thirstRefillPerSec = 38`),
    clamped to `[0, 100]`, and set `state.isDrinking = true` (while thirst < 99.9).
- **Kid-friendly performance scaling**:
  - `limiting = Math.min(hunger, thirst)`.
  - Above `25`: `performanceScale = 1.0`.
  - Below `25`: linear ramp down to `0.65` at `0`: `0.65 + 0.35 * clamp(limiting / 25, 0, 1)`.

______________________________________________________________________

### 2. Flight Physics Scaling (`src/flightPhysics/`)

#### [MODIFY] `src/flightPhysics/FlightDynamics.ts`

- Add an optional `performanceScale = 1` parameter to
  `FlightDynamics.step(state, input, dt, groundHeight = 0, performanceScale = 1)` (preserving backwards compatibility
  with existing callers/tests).
- Clamp `scale = clamp(performanceScale, 0.5, 1)` and apply it to effective `minSpeed`, `cruiseSpeed`, `maxSpeed`,
  `flapLiftImpulse`, `flapSpeedBoost`, and `maxVerticalBoost`.
- Update the `isGliding` check to compare against `effectiveCruiseSpeed * 0.96`.
- Because `effectiveMinSpeed = cfg.minSpeed * scale > 0` (e.g. `9 * 0.65 = 5.85 m/s`), the bird can never stall or crash
  even at `0` Hunger/Thirst.

______________________________________________________________________

### 3. Collectible Regeneration (`src/entities/`)

#### [MODIFY] `src/entities/CollectiblesManager.ts`

- Extend `CollectibleInstance.state` to `'active' | 'collecting' | 'collected' | 'respawning'` and add
  `respawnTimer: number` (allocation-free, stored directly on existing instances).
- When a collectible finishes its `'collecting'` shrink-out animation:
  - Set `state = 'collected'` and assign `respawnTimer`:
    - `fruit` / `banana`: `25 + Math.random() * 10` (`25–35s`).
    - `ring`: `40 + Math.random() * 10` (`40–50s`).
- In `updateVisuals(dt)`:
  - Decrement `respawnTimer` for `'collected'` items; when `<= 0`, transition to `'respawning'` with `animTimer = 0`.
  - For `'respawning'` items (`RESPAWN_ANIM_DURATION = 0.45s`), animate a smooth ease-out-back scale-up pop-in
    (`0 -> 1.12 -> 1.0`), then transition back to `'active'`.
- `checkPickups` and `readDebugHitbox` continue to only match `item.state === 'active'`.

______________________________________________________________________

### 4. HUD & Procedural Audio Feedback (`src/ui/`, `src/engine/`)

#### [MODIFY] `src/ui/HudOverlay.ts`

- **Ongoing session counters**: Display `ringsCollected`, `fruitsCollected`, and `bananasCollected` as running session
  counts (e.g. `12`) instead of `12 / 24`, and remove the one-time "All Treasures Found" cap logic.
- **Hunger & Thirst progress bars**:
  - Add a compact, kid-friendly top-left vitals panel with two colorful progress bars:
    - **Food / Hunger** (warm orange-to-lime gradient bar + fruit icon).
    - **Water / Thirst** (sky-to-aqua gradient bar + water-droplet icon).
  - Inject a `@keyframes hud-vitals-pulse` style rule once in the constructor and toggle a pulsing animation when a bar
    drops below `25%`.
  - Minimize DOM writes by caching last rendered integer percentages and low-warning states.

#### [MODIFY] `src/engine/AudioSystem.ts`

- Add `playWaterSip()` with a gentle anti-spam cooldown (`~0.32s`, ticked down in `updateFlightAmbience`) that
  synthesizes a subtle, pleasant water-sip / droplet cue (soft rising sine bloop + light high-passed splash shimmer)
  while skimming the river.

______________________________________________________________________

### 5. Main Loop Wiring (`src/main.ts`)

#### [MODIFY] `src/main.ts`

- Create `survivalSystem = new SurvivalSystem()` and `survivalState = createInitialSurvivalState()`.
- In `onFixedUpdate` (only while flying, paused when Bird Select menu is open):
  - Pass `survivalState.performanceScale` into `flightDynamics.step(...)`.
  - Query `isOverWater = terrain.isWaterAt(x, z)` and `heightAboveWater = y - terrain.getWaterLevel()`.
  - Step
    `survivalSystem.step(survivalState, { dt: fixedDt, flappedThisStep: flightState.flappedThisStep, isOverWater, heightAboveWater })`.
  - If `survivalState.isDrinking`, call `audio.playWaterSip()`.
  - On pickup of `'fruit'` or `'banana'`, call `survivalSystem.feed(survivalState, event.kind)`.
  - Pass `allDone = false` (or remove `allDone`) when calling `audio.playPickup(event.kind)`.
- In `onRender`, pass `survivalState` to `hudOverlay.update(...)`.

______________________________________________________________________

### 6. Unit Tests (`src/flightPhysics/__tests__/`)

#### [NEW] `src/flightPhysics/__tests__/SurvivalSystem.test.ts`

- Verify hunger and thirst decay smoothly over ~2.5–3 minutes and clamp at `0`.
- Verify frequent flapping increases decay rate.
- Verify eating fruit (`+30`) and banana (`+40`) refills hunger and clamps at `100`.
- Verify flying over water within `3.5m` refills thirst and sets `isDrinking`, while flying high or over land does not.
- Verify `performanceScale` stays `1.0` at `>= 25`, scales linearly below `25`, and floors at `0.65` at `0`.

#### [MODIFY] `src/flightPhysics/__tests__/FlightDynamics.test.ts`

- Add a test confirming `performanceScale = 0.65` reduces cruise speed and flap lift while still guaranteeing no stall
  (`speed >= config.minSpeed * 0.65 > 0`) during prolonged steep climbs.

## Verification Plan

### Automated Tests

```bash
npm run typecheck
npm run test
npm run build
```

### Manual Verification

- Fly through rings, fruits, and bananas and verify they respawn smoothly after ~25–35s (food) / ~40–50s (rings) with a
  pop-in animation and that HUD counters increment continuously.
- Fly until Hunger or Thirst drops below `25%` and verify the HUD bar pulses gently and flight speed/flap lift feels
  noticeably slower without ever stalling or crashing.
- Eat a fruit/banana to confirm Hunger refills immediately; skim low over the river (`<= 3.5m`) to confirm Thirst
  refills smoothly with the subtle water-sip audio cue.
