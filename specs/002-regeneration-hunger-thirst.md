# Delta 002: Collectible Regeneration & Hunger/Thirst Dynamics

## Goal

Make the jungle infinitely playable by regenerating collected rings and food over time, and introduce a kid-friendly
Hunger & Thirst mechanic that gently slows the bird down when neglected.

## Requirements

### 1. Ring & Food Regeneration

- Collected fruits/bananas respawn after `~25–35s` and golden rings after `~40–50s` with a smooth scale-up pop-in
  animation.
- Adjust the HUD counter behavior so it cleanly reflects ongoing collection (e.g. total collected count for the session
  instead of capping at `total / total`).

### 2. Hunger & Thirst Simulation

- Implement Hunger (`0..100`, `100` = full) and Thirst (`0..100`, `100` = hydrated) as pure simulation logic
  (independent of rendering).
- Both values decay slowly during flight (e.g. ~2.5–3 minutes from `100` to `0`, slightly faster when flapping
  frequently).
- **Refilling:**
  - Collecting a fruit or banana restores Hunger (e.g. `+30` for fruit, `+40` for banana).
  - Flying low over the river water (within `~3.5m` of the water surface) or skimming the water restores Thirst
    smoothly.
- **Kid-Friendly Penalty (No Game Over / No Stall):**
  - When Hunger or Thirst drops below `25`, linearly scale down effective flight speed and flap lift down to a floor of
    `~65%` at `0`.
  - Guarantee the bird can never stall or crash even at `0` Hunger/Thirst.

### 3. HUD & Audio Feedback

- Add two compact, colorful progress bars (Food/Hunger & Water/Thirst) to the HUD that pulse gently when below `25%`.
- Add a subtle procedural drinking/water-sip audio cue when refilling Thirst.

## Acceptance Criteria

- Collected rings and fruits/bananas respawn smoothly after their cooldown.
- Hunger and thirst decrease noticeably over time; eating fruit/bananas refills hunger, skimming the river refills
  thirst.
- Low hunger/thirst visibly slows flight without ever causing a stall or crash.
- Unit tests cover hunger/thirst decay, refill clamping, and the speed-scaling floor.
