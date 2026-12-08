# Delta 004: Ambient Wildlife (Flock Birds, Hummingbirds & Jungle Animals)

## Goal

Bring the larger jungle world to life with other flying birds, hummingbirds, and ground/riverbank animals, while
strictly maintaining 60 FPS.

## Requirements

### 1. Ambient Flying Birds (Flocks)

- Spawn `2–3` small flocks (e.g. `18–24` birds total) of colorful tropical birds circling gracefully over the river
  valley and around giant tree canopies.
- Birds follow smooth looping paths with gentle altitude waves, animated wingbeats (with individual phase offsets), and
  subtle banking into turns.

### 2. Hummingbirds

- Include **Hummingbirds** as a distinct ambient bird species with rapid wingbeats.
- Hummingbirds dart around flowering plants/bushes and hover briefly to drink nectar before flitting to the next plant.

### 3. Ground & Riverbank Animals

- Spawn `12–18` charming low-poly procedural animals along the sandy riverbanks and sunny glades (e.g. **River Turtles**
  basking/crawling slowly near the water or swimming along the surface, and **Jungle Capybaras or Frogs** along the
  grass/shore).
- Animals follow simple idle/wander behaviors snapped to the terrain surface and avoid entering deep water (except
  swimming turtles).
- Keep all wildlife non-blocking (no harsh collision bounce) or use a very gentle avoidance radius so they never
  frustrate the player.

## Acceptance Criteria

- Flocks of animated birds are clearly visible soaring in the sky and around giant trees.
- Hummingbirds hover and drink nectar near plants/bushes.
- Ground/shore animals populate the riverbanks and move organically on the terrain surface.
- Total draw calls stay well within budget and frame rate remains locked at 60 FPS in Chrome (1080p).
