import { describe, expect, it } from 'vitest';
import { CollectiblesManager } from '../../entities/CollectiblesManager.ts';
import type { TreeCollider } from '../../flightPhysics/CollisionResolver.ts';
import { InstancedFoliage, SpatialGrid } from '../InstancedFoliage.ts';
import { JUNGLE_BIOME } from '../JungleBiome.ts';
import { JungleTerrain } from '../JungleTerrain.ts';

describe('JungleTerrain & World Systems', () => {
  const terrain = new JungleTerrain(JUNGLE_BIOME);

  it('carves the winding river channel strictly below waterLevel and keeps hills above waterLevel', () => {
    const waterLevel = terrain.getWaterLevel();

    for (const z of [-300, -150, 0, 110, 260]) {
      const centerX = terrain.getRiverCenterX(z);
      const halfWidth = terrain.getRiverHalfWidth(z);

      // Mid-channel riverbed must sit below water surface.
      const bedHeight = terrain.sampleHeight(centerX, z);
      expect(bedHeight).toBeLessThan(waterLevel - 1.0);
      expect(terrain.isWaterAt(centerX, z)).toBe(true);

      // Dry hillsides well outside the channel must sit above water surface.
      const eastBankX = centerX + halfWidth + 45;
      if (Math.abs(eastBankX) < JUNGLE_BIOME.terrain.worldSize * 0.45) {
        const bankHeight = terrain.sampleHeight(eastBankX, z);
        expect(bankHeight).toBeGreaterThan(waterLevel + 1.0);
        expect(terrain.isWaterAt(eastBankX, z)).toBe(false);
      }
    }
  });

  it('produces deterministic, continuous heights and upward unit normals across the grid', () => {
    const terrainCopy = new JungleTerrain(JUNGLE_BIOME);
    expect(terrain.sampleHeight(42.3, -88.7)).toBeCloseTo(
      terrainCopy.sampleHeight(42.3, -88.7),
      6,
    );

    // Continuity check across adjacent samples.
    const hA = terrain.sampleHeight(65.0, -40.0);
    const hB = terrain.sampleHeight(65.05, -40.05);
    expect(Math.abs(hA - hB)).toBeLessThan(0.25);

    // Normal check: unit length and pointing upward.
    const normal = { x: 0, y: 0, z: 0 };
    terrain.sampleNormal(80, -120, normal);
    const len = Math.hypot(normal.x, normal.y, normal.z);
    expect(len).toBeCloseTo(1, 5);
    expect(normal.y).toBeGreaterThan(0.3);
  });

  it('queries SpatialGrid 9-neighbor cells accurately without missing nearby trees', () => {
    const grid = new SpatialGrid(860, 16);
    grid.insert({
      x: 15.8, // right next to a 16m cell boundary
      z: -16.2,
      baseY: 4,
      trunkHeight: 10,
      trunkRadius: 0.7,
      crownY: 15,
      crownRadius: 5.0,
    });

    const out: TreeCollider[] = [];
    const foundNear = grid.query9Cells(17.2, -15.5, 1.0, out);
    expect(foundNear).toBe(1);

    const foundFar = grid.query9Cells(-120, 120, 1.0, out);
    expect(foundFar).toBe(0);
  });

  it('places instanced jungle foliage, giant trees, and collectibles cleanly and counts swept pickups', () => {
    expect(JUNGLE_BIOME.terrain.worldSize).toBe(1720);
    expect(JUNGLE_BIOME.terrain.playableHalfExtent).toBe(850);

    const foliage = new InstancedFoliage(JUNGLE_BIOME, terrain);
    expect(foliage.treeColliders.length).toBeGreaterThan(1000);
    expect(foliage.giantTreeAnchors.length).toBeGreaterThan(0);
    expect(foliage.palmCrownAnchors.length).toBeGreaterThan(0);

    // Verify giant emergent trees registered tall trunk colliders (>= 20m).
    const giantColliders = foliage.treeColliders.filter((c) => c.trunkHeight >= 20);
    expect(giantColliders.length).toBeGreaterThan(0);

    const collectibles = new CollectiblesManager(JUNGLE_BIOME, terrain, foliage);
    const initialScore = collectibles.getScore();
    expect(initialScore.totalRings).toBe(
      JUNGLE_BIOME.collectibles.riverRingCount + JUNGLE_BIOME.collectibles.valleyRingCount,
    );
    expect(initialScore.totalFruits).toBe(JUNGLE_BIOME.collectibles.fruitCount);
    expect(initialScore.totalBananas).toBe(JUNGLE_BIOME.collectibles.bananaCount);

    // Fly through the very first river ring ahead of spawn.
    const zFirst = JUNGLE_BIOME.spawnPosition.z - 36;
    const riverX = terrain.getRiverCenterX(zFirst) * 0.45 + JUNGLE_BIOME.spawnPosition.x * 0.55;
    const ringY = Math.max(
      terrain.sampleHeight(riverX, zFirst) + 5.5,
      terrain.getWaterLevel() + 8.5,
    );

    let pickedKind: string | null = null;
    collectibles.checkPickups(
      { x: riverX, y: ringY, z: zFirst + 6 },
      { x: riverX, y: ringY, z: zFirst - 6 },
      (ev) => {
        pickedKind = ev.kind;
      },
    );

    expect(pickedKind).toBe('ring');
    expect(collectibles.getScore().ringsCollected).toBe(1);

    // Find an active banana hitbox and fly through it to verify swept banana pickup.
    const hitbox = { x: 0, y: 0, z: 0, radius: 0, kind: 'ring' as 'ring' | 'fruit' | 'banana' };
    let foundBanana = false;
    for (let i = 0; i < collectibles.getItemCount(); i++) {
      if (collectibles.readDebugHitbox(i, hitbox) && hitbox.kind === 'banana') {
        foundBanana = true;
        break;
      }
    }
    expect(foundBanana).toBe(true);

    let bananaPickedKind: string | null = null;
    collectibles.checkPickups(
      { x: hitbox.x, y: hitbox.y, z: hitbox.z + 4 },
      { x: hitbox.x, y: hitbox.y, z: hitbox.z - 4 },
      (ev) => {
        bananaPickedKind = ev.kind;
      },
    );
    expect(bananaPickedKind).toBe('banana');
    expect(collectibles.getScore().bananasCollected).toBe(1);

    collectibles.dispose();
    foliage.dispose();
  });
});
