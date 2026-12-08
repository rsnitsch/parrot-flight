# Delta 003: Landing, Ground Walking & Branch Perching

## Goal

Allow the bird to transition smoothly from flight into landing on the ground or perching on tree branches, walk/hop on
terrain, and take off again at any time.

## Requirements

### 1. Ground Landing & Walking

- Add a dedicated Land control (Xbox `B` button or `LT` trigger; Keyboard `C` or `Shift`).
- **Landing on Ground:** When close to dry terrain (not over water, height `< 2.5m`) and the player triggers/holds Land
  (or approaches gently at low speed), bypass the normal soft bounce and settle smoothly onto the ground.
- **Walking:** While grounded, the Left Stick (or WASD/Arrows) moves and turns the bird along the terrain surface,
  leveling pitch and roll out to `0`. Tree trunks block movement gently without bouncing the bird into the air.
- **Takeoff:** Pressing Flap (`A` / `RT` / `Space`) immediately launches the bird upward with a takeoff boost and
  transitions smoothly back into flight.

### 2. Perching on Branches

- Make the visible branches of giant trees and upper limbs of rainforest trees perchable.
- When the bird is within `~3.0m` of a valid perch spot and the player triggers Land (or flies slowly near a branch with
  Land held), smoothly magnetize and settle the bird onto the branch.
- While perched, the bird stays anchored to the branch; Left Stick lets the bird look/turn around on the perch; Right
  Stick orbits the camera freely; Flap takes off.
- Show a subtle on-screen prompt in the HUD (e.g. `"Press B / C to Perch"` or `"Land"`) when a valid landing or perch
  spot is in range, and include perch volumes in the hitbox debug view.

### 3. Ground & Perch Animations & Camera

- Add a **folded-wing pose** when grounded or perched (wings tucked neatly against the torso, subtle breathing bob,
  occasional head/tail idle movement).
- Add a playful **hop/waddle animation** when moving on the ground.
- Smoothly pull the follow camera slightly closer when walking or perched.

### 4. Integration with Hunger/Thirst

- Standing near the river shoreline while grounded also refills Thirst.

## Acceptance Criteria

- Bird can land smoothly on dry ground, walk/hop around, and take off cleanly via `A` / `RT` / `Space`.
- Bird can perch reliably on giant tree branches without triggering the tree soft-bounce.
- Wings fold neatly when landed/perched and unfold smoothly on takeoff.
- Unit tests verify locomotion state transitions (flying, walking, perched) and ensure no stuck or invalid states.
