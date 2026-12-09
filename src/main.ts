import * as THREE from 'three';
import { AudioSystem } from './engine/AudioSystem.ts';
import { FollowCamera } from './engine/FollowCamera.ts';
import { GameLoop } from './engine/GameLoop.ts';
import { HitboxDebugRenderer } from './engine/HitboxDebugRenderer.ts';
import { Renderer } from './engine/Renderer.ts';
import { CollectiblesManager } from './entities/CollectiblesManager.ts';
import {
  DEFAULT_BIRD_SPECIES_ID,
  getBirdSpeciesConfig,
  type BirdSpeciesId,
} from './entities/birds/BirdSpecies.ts';
import { ProceduralBird } from './entities/birds/ProceduralBird.ts';
import { WingAnimator } from './entities/birds/WingAnimator.ts';
import { AmbientWildlifeManager } from './entities/wildlife/AmbientWildlifeManager.ts';
import { CollisionResolver } from './flightPhysics/CollisionResolver.ts';
import { createFlightConfig, type FlightConfig } from './flightPhysics/FlightConfig.ts';
import { FlightDynamics } from './flightPhysics/FlightDynamics.ts';
import { createInitialFlightState } from './flightPhysics/FlightState.ts';
import {
  LocomotionController,
  type WorldLocomotionQuery,
} from './flightPhysics/LocomotionController.ts';
import {
  createInitialSurvivalState,
  SurvivalSystem,
  type SurvivalStepInput,
} from './flightPhysics/SurvivalSystem.ts';
import { InputManager } from './input/InputManager.ts';
import { BirdSelectMenu } from './ui/BirdSelectMenu.ts';
import { HudOverlay } from './ui/HudOverlay.ts';
import { InputDebugOverlay } from './ui/InputDebugOverlay.ts';
import { Atmosphere } from './world/Atmosphere.ts';
import { InstancedFoliage } from './world/InstancedFoliage.ts';
import { createDefaultBiomeRegistry } from './world/JungleBiome.ts';
import { JungleTerrain } from './world/JungleTerrain.ts';
import { RiverWater } from './world/RiverWater.ts';

const BIRD_COLLIDER_RADIUS = 0.42;

/**
 * Milestone 4 bootstrap: complete Parrot Flight experience featuring procedural
 * Web Audio SFX & jungle ambience, controller-navigable Start/Pause Bird Select
 * menu (Hyacinth Macaw default, Scarlet Macaw, Toco Toucan, Sulphur Cockatoo),
 * live 3D bird preview showcase, and plug-and-play BiomeRegistry readiness.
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
    1900,
  );

  const renderer = new Renderer(container, camera);
  const audio = new AudioSystem();

  // Build procedural world & atmosphere from the active BiomeDefinition.
  const atmosphere = new Atmosphere(scene, biome);
  const terrain = new JungleTerrain(biome);
  scene.add(terrain.mesh);

  const riverWater = new RiverWater(biome, terrain);
  scene.add(riverWater.mesh);

  const foliage = new InstancedFoliage(biome, terrain);
  scene.add(foliage.group);

  const collectibles = new CollectiblesManager(biome, terrain, foliage);
  scene.add(collectibles.group);

  const wildlife = new AmbientWildlifeManager(biome, terrain, foliage);
  scene.add(wildlife.group);

  // Allocation-free locomotion & collision query adapter bridging world modules to pure flightPhysics.
  const worldCollision: WorldLocomotionQuery = {
    sampleTerrainHeight: (x, z) => terrain.sampleHeight(x, z),
    sampleTerrainNormal: (x, z, out) => terrain.sampleNormal(x, z, out),
    getWaterLevel: () => terrain.getWaterLevel(),
    isWaterAt: (x, z) => terrain.isWaterAt(x, z),
    queryObstacles: (x, z, radius, out) => foliage.queryObstacles(x, z, radius, out),
    queryPerches: (x, z, radius, out) => foliage.queryPerches(x, z, radius, out),
  };

  const baseFlightOverrides: Partial<FlightConfig> = {
    arenaHalfExtent: biome.terrain.playableHalfExtent,
    maxAltitude: 145,
    minAltitude: 0.85,
    bounceUpwardBoost: 2.1,
    bounceMinPitchRad: 0.07,
    bounceGraceDuration: 0.14,
  };

  let currentSpeciesId: BirdSpeciesId = DEFAULT_BIRD_SPECIES_ID;
  const initialSpecies = getBirdSpeciesConfig(currentSpeciesId);

  const flightConfig = createFlightConfig(baseFlightOverrides, initialSpecies.flightModifiers);
  const flightDynamics = new FlightDynamics(flightConfig);
  const locomotionController = new LocomotionController({
    birdRadius: BIRD_COLLIDER_RADIUS,
  });
  const survivalSystem = new SurvivalSystem();
  const survivalState = createInitialSurvivalState();
  const survivalStepInput: SurvivalStepInput = {
    dt: 0,
    flappedThisStep: false,
    isOverWater: false,
    heightAboveWater: 0,
    isNearShoreline: false,
    decayMultiplier: 1,
  };
  let fastDecayDebug = false;
  const onDebugKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F2' && !e.repeat) {
      e.preventDefault();
      fastDecayDebug = !fastDecayDebug;
      console.info(`[Debug] Fast hunger/thirst decay (5x): ${fastDecayDebug ? 'ON' : 'OFF'}`);
    }
  };
  window.addEventListener('keydown', onDebugKeyDown);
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
    foliage.perchSpots,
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

  let bird = new ProceduralBird(initialSpecies);
  let wingAnimator = new WingAnimator(bird.joints, initialSpecies.wingAnim);
  bird.syncTransform(flightState, 1);
  scene.add(bird.group);

  const followCamera = new FollowCamera(camera);

  const inputManager = new InputManager({
    leftDeadzone: 0.15,
    rightDeadzone: 0.15,
    triggerThreshold: 0.25,
  });

  const toggleInvertY = (): void => {
    inputManager.setInvertY(!inputManager.getInvertY());
  };

  const toggleMute = (): void => {
    audio.unlock();
    audio.toggleMute();
  };

  const setBirdSpecies = (speciesId: BirdSpeciesId, playPreviewFeedback: boolean): void => {
    if (speciesId === currentSpeciesId) {
      return;
    }
    currentSpeciesId = speciesId;
    const nextSpecies = getBirdSpeciesConfig(speciesId);

    scene.remove(bird.group);
    bird.dispose();

    bird = new ProceduralBird(nextSpecies);
    wingAnimator = new WingAnimator(bird.joints, nextSpecies.wingAnim);
    bird.syncTransform(flightState, 1);
    scene.add(bird.group);

    const updatedConfig = createFlightConfig(baseFlightOverrides, nextSpecies.flightModifiers);
    flightDynamics.setConfig(updatedConfig);
    flightState.speed = THREE.MathUtils.clamp(
      flightState.speed,
      updatedConfig.minSpeed,
      updatedConfig.maxSpeed,
    );

    if (playPreviewFeedback) {
      wingAnimator.triggerPreviewFlap(0.95);
      audio.unlock();
      audio.playUiMove();
      audio.playFlap(0.65);
    }
  };

  let menuPreviewTime = 0;

  const openPauseMenu = (): void => {
    audio.unlock();
    audio.playUiMove();
    birdSelectMenu.open('pause', currentSpeciesId);
    hudOverlay.setVisible(false);
  };

  const startOrResumeFlight = (): void => {
    audio.unlock();
    audio.playUiConfirm();
    birdSelectMenu.close();
    hudOverlay.setVisible(true);

    // Sync previous transform to current so there is no interpolation jump on resume.
    flightState.previousPosition.x = flightState.position.x;
    flightState.previousPosition.y = flightState.position.y;
    flightState.previousPosition.z = flightState.position.z;
    flightState.previousYaw = flightState.yaw;
    flightState.previousPitch = flightState.pitch;
    flightState.previousRoll = flightState.roll;
  };

  const hudOverlay = new HudOverlay(container, {
    onToggleInvertY: toggleInvertY,
    onToggleHitboxes: () => {
      hitboxDebug.toggleVisible();
    },
    onToggleMute: toggleMute,
    onOpenMenu: openPauseMenu,
  });
  hudOverlay.setVisible(false);

  const birdSelectMenu = new BirdSelectMenu(
    container,
    currentSpeciesId,
    biomeRegistry.list(),
    {
      onSelectSpecies: (speciesId) => {
        setBirdSpecies(speciesId, true);
      },
      onConfirm: startOrResumeFlight,
      onToggleInvertY: toggleInvertY,
      onToggleMute: toggleMute,
    },
  );
  birdSelectMenu.open('start', currentSpeciesId);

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
    survivalState,
    latestInput.invertY,
    hitboxDebug.isVisible(),
    audio.isMuted(),
    latestInput.activeDevice,
    0,
  );
  birdSelectMenu.syncState(
    latestInput.invertY,
    audio.isMuted(),
    latestInput.activeDevice,
  );

  // Place camera smoothly into the live bird preview framing at startup.
  followCamera.updateMenuPreview(flightState, 0, 1 / 60, spawnGround);

  const gameLoop = new GameLoop({
    onFixedUpdate: (fixedDt) => {
      latestInput = inputManager.poll();

      // Unlock Web Audio on any controller button press as well as keyboard/mouse.
      if (
        latestInput.flapJustPressed ||
        latestInput.menuConfirmJustPressed ||
        latestInput.toggleMenuJustPressed ||
        latestInput.menuNavX !== 0
      ) {
        audio.unlock();
      }

      if (latestInput.toggleDebugJustPressed) {
        debugOverlay.toggleVisible();
      }

      const menuOpen = birdSelectMenu.isVisible();
      if (menuOpen) {
        menuPreviewTime += fixedDt;
        birdSelectMenu.handleInput(latestInput);

        // Keep wings gently hovering during the live 3D showcase preview.
        flightState.flappedThisStep = false;
        flightState.bouncedThisStep = false;
        flightState.isDiving = false;
        flightState.isGliding = false;
        wingAnimator.update(flightState, fixedDt);

        audio.updateFlightAmbience(0.1, true, fixedDt);
        audio.updateWildlifeAmbience(null, true, fixedDt);
        return;
      }

      if (latestInput.toggleMenuJustPressed) {
        openPauseMenu();
        return;
      }

      if (latestInput.toggleMuteJustPressed) {
        toggleMute();
      }

      if (latestInput.toggleHitboxesJustPressed) {
        hitboxDebug.toggleVisible();
      }

      // Advance flying, ground walking, or branch perching locomotion state.
      const collisionResult = locomotionController.step(
        flightState,
        latestInput,
        flightDynamics,
        collisionResolver,
        worldCollision,
        fixedDt,
        survivalState.performanceScale,
      );

      survivalStepInput.dt = fixedDt;
      survivalStepInput.flappedThisStep = flightState.flappedThisStep;
      survivalStepInput.isOverWater = terrain.isWaterAt(
        flightState.position.x,
        flightState.position.z,
      );
      survivalStepInput.heightAboveWater = flightState.position.y - terrain.getWaterLevel();
      const shoreDist = terrain.getSignedShoreDistance(
        flightState.position.x,
        flightState.position.z,
      );
      const isStandingStill =
        flightState.mode === 'walking' && flightState.groundSpeed <= 0.12;
      let isFacingRiver = false;
      if (isStandingStill && shoreDist <= 3.5) {
        const fwdX = -Math.sin(flightState.yaw);
        const fwdZ = -Math.cos(flightState.yaw);
        const aheadShoreDist = terrain.getSignedShoreDistance(
          flightState.position.x + fwdX * 2.5,
          flightState.position.z + fwdZ * 2.5,
        );
        isFacingRiver = aheadShoreDist < shoreDist - 1.5;
      }
      survivalStepInput.isNearShoreline = isStandingStill && shoreDist <= 3.5 && isFacingRiver;
      const isResting = flightState.mode === 'perched' || isStandingStill;
      const activityDecayMultiplier = isResting
        ? 0.25
        : flightState.mode === 'walking'
          ? 0.5
          : 1.0;
      survivalStepInput.decayMultiplier = activityDecayMultiplier * (fastDecayDebug ? 5 : 1);
      survivalSystem.step(survivalState, survivalStepInput);

      if (survivalState.isDrinking) {
        audio.playWaterSip();
      }

      if (survivalState.hunger < 25 || survivalState.thirst < 25) {
        if (audio.playTiredWarning()) {
          hudOverlay.triggerExhaustedPulse();
        }
      }

      if (flightState.landedThisStep) {
        audio.playLand(flightState.mode === 'perched' ? 'perch' : 'ground');
      }

      if (flightState.flappedThisStep) {
        audio.playFlap(flightState.lastFlapStrength);
      } else if (
        flightState.mode === 'flying' &&
        !flightState.tookOffThisStep &&
        latestInput.flapJustPressed &&
        survivalState.performanceScale < 0.999 &&
        flightState.flapCooldown > 0
      ) {
        audio.playExhaustedFlap();
        hudOverlay.triggerExhaustedPulse();
      }

      if (collisionResult && collisionResult.collided && collisionResult.surface) {
        audio.playBounce(collisionResult.surface);
      }

      collectibles.checkPickups(
        flightState.previousPosition,
        flightState.position,
        (event) => {
          if (event.kind === 'fruit' || event.kind === 'banana') {
            survivalSystem.feed(survivalState, event.kind);
          }
          hudOverlay.notifyPickup(event.kind);
          audio.playPickup(event.kind, false);
        },
      );

      wingAnimator.update(flightState, fixedDt);
      followCamera.updateOrbit(
        latestInput.cameraOrbitX,
        latestInput.cameraOrbitY,
        fixedDt,
        flightState.mode !== 'perched',
      );

      const cfg = flightDynamics.getConfig();
      const speedNorm =
        flightState.mode === 'flying'
          ? THREE.MathUtils.clamp(
              (flightState.speed - cfg.minSpeed) / Math.max(0.01, cfg.maxSpeed - cfg.minSpeed),
              0,
              1,
            )
          : 0;
      audio.updateFlightAmbience(speedNorm, false, fixedDt);
      audio.updateWildlifeAmbience(
        wildlife.sampleAudioProximity(flightState.position),
        false,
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
      const menuOpen = birdSelectMenu.isVisible();
      bird.syncTransform(flightState, menuOpen ? 1 : alpha);

      const camFloor = collisionResolver.sampleCameraFloorHeight(
        camera.position.x,
        camera.position.z,
        bird.group.position.x,
        bird.group.position.z,
        worldCollision,
      );

      if (menuOpen) {
        followCamera.updateMenuPreview(flightState, menuPreviewTime, frameDt, camFloor);
      } else {
        followCamera.update(
          flightState,
          flightDynamics.getConfig(),
          alpha,
          frameDt,
          camFloor,
        );
      }

      riverWater.update(frameDt);
      collectibles.updateVisuals(frameDt);
      wildlife.update(frameDt, flightState.position);
      hitboxDebug.update(flightState, collectibles, menuOpen ? 1 : alpha, frameDt);

      renderer.render(scene);

      if (menuOpen) {
        birdSelectMenu.syncState(
          latestInput.invertY,
          audio.isMuted(),
          latestInput.activeDevice,
        );
      } else {
        hudOverlay.update(
          collectibles.getScore(),
          survivalState,
          latestInput.invertY,
          hitboxDebug.isVisible(),
          audio.isMuted(),
          latestInput.activeDevice,
          frameDt,
          flightState.mode,
          flightState.nearbyPrompt,
        );
      }

      debugOverlay.update(latestInput, loopStats, renderer.getStats());
    },
  });

  gameLoop.start();

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('keydown', onDebugKeyDown);
    gameLoop.stop();
    audio.dispose();
    inputManager.dispose();
    birdSelectMenu.dispose();
    hudOverlay.dispose();
    debugOverlay.dispose();
    bird.dispose();
    hitboxDebug.dispose();
    wildlife.dispose();
    collectibles.dispose();
    foliage.dispose();
    riverWater.dispose();
    terrain.dispose();
    atmosphere.dispose();
    renderer.dispose();
  });
}

bootstrap();
