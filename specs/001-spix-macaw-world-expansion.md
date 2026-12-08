# Delta 001: Spix's Macaw ("Rio"), Larger World, Giant Trees & Bananas

## Goal

Expand the Tropical Jungle world in size and verticality, add a new playable Spix's Macaw ("Rio"-style blue parrot),
introduce giant emergent jungle trees with visible branches, and add procedural bananas as a distinct collectible fruit.

## Requirements

### 1. New Playable Bird: Spix's Macaw (`spix_macaw`)

- **Visuals:** Distinct from the deep-cobalt `hyacinth_macaw` (which has yellow eye rings):
  - Bright sky-blue / turquoise-blue body and wings, paler blue-grey head, dark slate/black curved beak, pale grey bare
    facial skin around the eyes (no yellow rings), and a slightly sleeker scale (`~0.92`).
- **Flight Feel:** Agile and lively (high agility/flap responsiveness, balanced speed).
- **UI:** Update bird select menu grid layout so 5 bird cards display cleanly without overflow on 1080p and smaller
  screens.

### 2. Larger Map & Adjusted View Range

- Double the world size.
- Scale foliage and collectible counts proportionally while keeping total draw calls low (`< 45`).
- Ensure that distant hills remain atmospheric without hiding the horizon.

### 3. Giant Emergent Trees (Riesenbäume)

- Add giant trees (height `26m–42m`, wide flared buttress roots, **3–4 distinct thick horizontal/angled limbs**
  extending from the upper trunk, and a broad multi-lobed canopy).
- Implement proper collision handling for trunk and oblate canopies.

### 4. Procedural Bananas

- Add **Bananas** as a distinct collectible alongside existing tropical fruits (or as a visual/typed variant of fruits
  placed near giant tree branches and palm crowns).
- Ensure bananas are clearly recognizable in flight and included in the pickup burst & HUD feedback.

## Acceptance Criteria

- 5 playable birds selectable via controller & keyboard; Spix's Macaw looks clearly distinct from Hyacinth Macaw.
- World feels noticeably larger with towering giant trees featuring visible branches.
- Curved yellow bananas spawn near trees/palms and can be collected.
- Constant 60 FPS in Chrome (1080p); all Vitest tests and builds pass.
