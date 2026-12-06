import * as THREE from 'three';
import { FollowCamera } from './engine/FollowCamera.ts';
import { GameLoop } from './engine/GameLoop.ts';
import { HitboxDebugRenderer } from './engine/HitboxDebugRenderer.ts';
import { Renderer } from './engine/Renderer.ts';
import { CollectiblesManager } from './entities/CollectiblesManager.ts';
import { SCARLET_MACAW_CONFIG } from './entities/birds/BirdSpecies.ts';
import { ProceduralBird } from './entities/birds/ProceduralBird.ts';
import { WingAnimator } from './entities/birds/WingAnimator.ts';
import {
  CollisionResolver,
  type WorldCollisionQuery,
} from './flightPhysics/CollisionResolver.ts';
import { createFlightConfig } from './flightPhysics/FlightConfig.ts';
import { FlightDynamics } from './flightPhysics/FlightDynamics.ts';
import { createInitialFlightState } from './flightPhysics/FlightState.ts';
import { InputManager } from './input/InputManager.ts';
import { HudOverlay } from './ui/HudOverlay.ts';
import { InputDebugOverlay } from './ui/InputDebugOverlay.ts';
import { Atmosphere } from './world/Atmosphere.ts';
import { InstancedFoliage } from './world/InstancedFoliage.ts';
import { createDefaultBiomeRegistry } from './world/JungleBiome.ts';
import { JungleTerrain } from './world/JungleTerrain.ts';
import { RiverWater } from './world/RiverWater.ts';

const BIRD_COLLIDER_RADIUS = 0.42;

/**
 * Milestone 3 bootstrap: playable procedural Jungle Biome featuring vertex-colored
 * FBM hills, winding turquoise river, InstancedMesh rainforest/palm groves,
 * tropical lighting & distance fog, soft collision bounce, golden rings & tropical
 * fruits, kid-friendly HUD counters, and toggleable hitbox/input debug views.
 */
function bootstrap(): void {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element');
  }

  const biomeRegistry = createDefaultBiomeRegistry();
  const biome = biomeRegistry.getDefault();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    980,
  );

  const renderer = new Renderer(container, camera);

  // Build procedural jungle world & atmosphere.
  const atmosphere = new Atmosphere(scene, biome);
  const terrain = new JungleTerrain(biome);
  scene.add(terrain.mesh);

  const riverWater = new RiverWater(biome, terrain);
  scene.add(riverWater.mesh);

  const foliage = new InstancedFoliage(biome, terrain);
  scene.add(foliage.group);

  const collectibles = new CollectiblesManager(biome, terrain, foliage);
  scene.add(collectibles.group);

  // Allocation-free collision query adapter bridging world modules to pure flightPhysics.
  const worldCollision: WorldCollisionQuery = {
    sampleTerrainHeight: (x, z) => terrain.sampleHeight(x, z),
    sampleTerrainNormal: (x, z, out) => terrain.sampleNormal(x, z, out),
    getWaterLevel: () => terrain.getWaterLevel(),
    isWaterAt: (x, z) => terrain.isWaterAt(x, z),
    queryObstacles: (x, z, radius, out) => foliage.queryObstacles(x, z, radius, out),
  };

  const species = SCARLET_MACAW_CONFIG;
  const flightConfig = createFlightConfig(
    {
      arenaHalfExtent: biome.terrain.playableHalfExtent,
      maxAltitude: 118,
      minAltitude: 0.85,
      bounceUpwardBoost: 2.1,
      bounceMinPitchRad: 0.07,
      bounceGraceDuration: 0.14,
    },
    species.flightModifiers,
  );
  const flightDynamics = new FlightDynamics(flightConfig);
  const collisionResolver = new CollisionResolver({
    birdRadius: BIRD_COLLIDER_RADIUS,
    softBoundaryStart: biome.terrain.softBoundaryStart,
  });

  const hitboxDebug = new HitboxDebugRenderer(
    foliage.allColliders,
    collectibles,
    {
      birdRadius: BIRD_COLLIDER_RADIUS,
      softBoundaryStart: biome.terrain.softBoundaryStart,
      playableHalfExtent: biome.terrain.playableHalfExtent,
    },
  );
  scene.add(hitboxDebug.group);

  const spawnGround = Math.max(
    terrain.sampleHeight(biome.spawnPosition.x, biome.spawnPosition.z),
    terrain.getWaterLevel(),
  );
  const spawnPos = {
    x: biome.spawnPosition.x,
    y: Math.max(biome.spawnPosition.y, spawnGround + 15),
    z: biome.spawnPosition.z,
  };
  const flightState = createInitialFlightState(spawnPos, flightConfig.cruiseSpeed);

  const bird = new ProceduralBird(species);
  const wingAnimator = new WingAnimator(bird.joints, species.wingAnim);
  bird.syncTransform(flightState, 1);
  scene.add(bird.group);

  const followCamera = new FollowCamera(camera);
  const initialCamGround = Math.max(
    terrain.sampleHeight(spawnPos.x, spawnPos.z + 8.6),
    terrain.getWaterLevel(),
  );
  followCamera.snapToTarget(flightState, flightDynamics.getConfig(), initialCamGround);

  const inputManager = new InputManager({
    leftDeadzone: 0.15,
    rightDeadzone: 0.15,
    triggerThreshold: 0.25,
  });

  const toggleInvertY = (): void => {
    inputManager.setInvertY(!inputManager.getInvertY());
  };

  const hudOverlay = new HudOverlay(container, {
    onToggleInvertY: toggleInvertY,
    onToggleHitboxes: () => {
      hitboxDebug.toggleVisible();
    },
  });

  // Debug overlay remains toggleable via F3 (Keyboard) or View/Select (Gamepad).
  const debugOverlay = new InputDebugOverlay(container, {
    onToggleInvertY: toggleInvertY,
    initialVisible: false,
  });

  // Pre-allocated scratch vector for atmosphere focus updates.
  const focusPos = new THREE.Vector3(spawnPos.x, spawnPos.y, spawnPos.z);
  atmosphere.updateFocus(focusPos);

  let latestInput = inputManager.poll();
  hudOverlay.update(
    collectibles.getScore(),
    latestInput.invertY,
    hitboxDebug.isVisible(),
    latestInput.activeDevice,
    0,
  );

  const gameLoop = new GameLoop({
    onFixedUpdate: (fixedDt) => {
      latestInput = inputManager.poll();

      if (latestInput.toggleDebugJustPressed) {
        debugOverlay.toggleVisible();
      }
      if (latestInput.toggleHitboxesJustPressed) {
        hitboxDebug.toggleVisible();
      }

      // Pass -1000 floor to FlightDynamics so CollisionResolver handles sloped terrain,
      // river water, and SpatialGrid tree colliders with upward-biased bounce normals.
      flightDynamics.step(flightState, latestInput, fixedDt, -1000);
      collisionResolver.resolve(
        flightState,
        flightDynamics.getConfig(),
        worldCollision,
        fixedDt,
      );

      collectibles.checkPickups(
        flightState.previousPosition,
        flightState.position,
        (event) => {
          hudOverlay.notifyPickup(event.kind, event.score);
        },
      );

      wingAnimator.update(flightState, fixedDt);
      followCamera.updateOrbit(
        latestInput.cameraOrbitX,
        latestInput.cameraOrbitY,
        fixedDt,
      );

      focusPos.set(
        flightState.position.x,
        flightState.position.y,
        flightState.position.z,
      );
      atmosphere.updateFocus(focusPos);
    },
    onRender: (alpha, frameDt, loopStats) => {
      bird.syncTransform(flightState, alpha);

      const camFloor = collisionResolver.sampleCameraFloorHeight(
        camera.position.x,
        camera.position.z,
        bird.group.position.x,
        bird.group.position.z,
        worldCollision,
      );
      followCamera.update(
        flightState,
        flightDynamics.getConfig(),
        alpha,
        frameDt,
        camFloor,
      );

      riverWater.update(frameDt);
      collectibles.updateVisuals(frameDt);
      hitboxDebug.update(flightState, collectibles, alpha, frameDt);

      renderer.render(scene);
      hudOverlay.update(
        collectibles.getScore(),
        latestInput.invertY,
        hitboxDebug.isVisible(),
        latestInput.activeDevice,
        frameDt,
      );
      debugOverlay.update(latestInput, loopStats, renderer.getStats());
    },
  });

  gameLoop.start();

  window.addEventListener('beforeunload', () => {
    gameLoop.stop();
    inputManager.dispose();
    hudOverlay.dispose();
    debugOverlay.dispose();
    bird.dispose();
    hitboxDebug.dispose();
    collectibles.dispose();
    foliage.dispose();
    riverWater.dispose();
    terrain.dispose();
    atmosphere.dispose();
    renderer.dispose();
  });
}

bootstrap();
