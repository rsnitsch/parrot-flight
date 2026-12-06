import * as THREE from 'three';
import { GameLoop } from './engine/GameLoop.ts';
import { Renderer } from './engine/Renderer.ts';
import { PlaceholderCraft } from './entities/PlaceholderCraft.ts';
import { InputManager } from './input/InputManager.ts';
import { InputDebugOverlay } from './ui/InputDebugOverlay.ts';
import { TestArena } from './world/TestArena.ts';

/**
 * Milestone 1 bootstrap: initializes Three.js renderer, fixed-timestep loop,
 * test arena, placeholder glider, input manager, and live debug overlay.
 */
function bootstrap(): void {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('Missing #app mount element');
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / Math.max(1, window.innerHeight),
    0.1,
    500,
  );

  const renderer = new Renderer(container, camera);
  const arena = new TestArena(scene);
  const craft = new PlaceholderCraft();
  scene.add(craft.group);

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

  // Simple M1 chase camera state with right-stick orbit & gentle auto-recenter.
  // Full FollowCamera with speed FOV and terrain clearance arrives in Milestone 2.
  let orbitYawOffset = 0;
  let orbitPitchOffset = 0;
  let orbitIdleTimer = 0;
  const desiredCameraPos = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const cameraInitialized = { done: false };

  let latestInput = inputManager.poll();

  const gameLoop = new GameLoop({
    onFixedUpdate: (fixedDt) => {
      latestInput = inputManager.poll();

      if (latestInput.toggleDebugJustPressed) {
        debugOverlay.toggleVisible();
      }

      craft.update(latestInput, fixedDt, arena.halfExtent);
      arena.updateSunTarget(craft.position);

      // Right stick free camera orbit with smooth recentering after release.
      const orbitActive =
        Math.abs(latestInput.cameraOrbitX) > 0 || Math.abs(latestInput.cameraOrbitY) > 0;
      if (orbitActive) {
        const orbitSpeed = 2.2;
        orbitYawOffset = THREE.MathUtils.clamp(
          orbitYawOffset - latestInput.cameraOrbitX * orbitSpeed * fixedDt,
          -THREE.MathUtils.degToRad(135),
          THREE.MathUtils.degToRad(135),
        );
        orbitPitchOffset = THREE.MathUtils.clamp(
          orbitPitchOffset + latestInput.cameraOrbitY * orbitSpeed * 0.75 * fixedDt,
          THREE.MathUtils.degToRad(-25),
          THREE.MathUtils.degToRad(50),
        );
        orbitIdleTimer = 0;
      } else {
        orbitIdleTimer += fixedDt;
        if (orbitIdleTimer > 0.5) {
          const recenterFactor = 1 - Math.exp(-3.5 * fixedDt);
          orbitYawOffset = THREE.MathUtils.lerp(orbitYawOffset, 0, recenterFactor);
          orbitPitchOffset = THREE.MathUtils.lerp(orbitPitchOffset, 0, recenterFactor);
        }
      }
    },
    onRender: (_alpha, frameDt, loopStats) => {
      const distance = 11.5;
      const baseElevation = THREE.MathUtils.degToRad(16);
      const totalYaw = craft.yaw + orbitYawOffset;
      const totalPitch = baseElevation + orbitPitchOffset;

      const horizDist = Math.cos(totalPitch) * distance;
      desiredCameraPos.set(
        craft.position.x + Math.sin(totalYaw) * horizDist,
        Math.max(1.2, craft.position.y + Math.sin(totalPitch) * distance),
        craft.position.z + Math.cos(totalYaw) * horizDist,
      );

      if (!cameraInitialized.done) {
        camera.position.copy(desiredCameraPos);
        cameraInitialized.done = true;
      } else {
        const smooth = 1 - Math.exp(-7 * Math.max(frameDt, 1 / 120));
        camera.position.lerp(desiredCameraPos, smooth);
      }

      lookTarget.set(craft.position.x, craft.position.y + 0.6, craft.position.z);
      camera.lookAt(lookTarget);

      renderer.render(scene);
      debugOverlay.update(latestInput, loopStats, renderer.getStats());
    },
  });

  gameLoop.start();

  window.addEventListener('beforeunload', () => {
    gameLoop.stop();
    inputManager.dispose();
    debugOverlay.dispose();
    craft.dispose();
    arena.dispose();
    renderer.dispose();
  });
}

bootstrap();
