import * as THREE from 'three';
import { FollowCamera } from './engine/FollowCamera.ts';
import { GameLoop } from './engine/GameLoop.ts';
import { Renderer } from './engine/Renderer.ts';
import { SCARLET_MACAW_CONFIG } from './entities/birds/BirdSpecies.ts';
import { ProceduralBird } from './entities/birds/ProceduralBird.ts';
import { WingAnimator } from './entities/birds/WingAnimator.ts';
import { createFlightConfig } from './flightPhysics/FlightConfig.ts';
import { FlightDynamics } from './flightPhysics/FlightDynamics.ts';
import { createInitialFlightState } from './flightPhysics/FlightState.ts';
import { InputManager } from './input/InputManager.ts';
import { InputDebugOverlay } from './ui/InputDebugOverlay.ts';
import { TestArena } from './world/TestArena.ts';

/**
 * Milestone 2 bootstrap: replaces the placeholder glider with the procedural
 * Scarlet Macaw, two-joint wing animation, kid-friendly arcade flight physics,
 * and smooth 3rd-person FollowCamera with right-stick orbit & auto-recenter.
 */
function bootstrap(): void {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element');
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    500,
  );

  const renderer = new Renderer(container, camera);
  const arena = new TestArena(scene);

  const species = SCARLET_MACAW_CONFIG;
  const flightConfig = createFlightConfig(
    { arenaHalfExtent: arena.halfExtent },
    species.flightModifiers,
  );
  const flightDynamics = new FlightDynamics(flightConfig);
  const flightState = createInitialFlightState({ x: 0, y: 14, z: 0 }, flightConfig.cruiseSpeed);

  const bird = new ProceduralBird(species);
  const wingAnimator = new WingAnimator(bird.joints, species.wingAnim);
  bird.syncTransform(flightState, 1);
  scene.add(bird.group);

  const followCamera = new FollowCamera(camera);
  followCamera.snapToTarget(flightState, flightDynamics.getConfig(), 0);

  const inputManager = new InputManager({
    leftDeadzone: 0.15,
    rightDeadzone: 0.15,
    triggerThreshold: 0.25,
  });

  const debugOverlay = new InputDebugOverlay(container, {
    onToggleInvertY: () => {
      inputManager.setInvertY(!inputManager.getInvertY());
    },
  });

  // Pre-allocated scratch vector for shadow frustum updates.
  const sunTargetPos = new THREE.Vector3();
  let latestInput = inputManager.poll();

  const gameLoop = new GameLoop({
    onFixedUpdate: (fixedDt) => {
      latestInput = inputManager.poll();

      if (latestInput.toggleDebugJustPressed) {
        debugOverlay.toggleVisible();
      }

      flightDynamics.step(flightState, latestInput, fixedDt, 0);
      wingAnimator.update(flightState, fixedDt);
      followCamera.updateOrbit(latestInput.cameraOrbitX, latestInput.cameraOrbitY, fixedDt);

      sunTargetPos.set(flightState.position.x, flightState.position.y, flightState.position.z);
      arena.updateSunTarget(sunTargetPos);
    },
    onRender: (alpha, frameDt, loopStats) => {
      bird.syncTransform(flightState, alpha);
      followCamera.update(flightState, flightDynamics.getConfig(), alpha, frameDt, 0);

      renderer.render(scene);
      debugOverlay.update(latestInput, loopStats, renderer.getStats());
    },
  });

  gameLoop.start();

  window.addEventListener('beforeunload', () => {
    gameLoop.stop();
    inputManager.dispose();
    debugOverlay.dispose();
    bird.dispose();
    arena.dispose();
    renderer.dispose();
  });
}

bootstrap();
