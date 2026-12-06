import * as THREE from 'three';

export interface RenderStats {
  calls: number;
  triangles: number;
}

/**
 * Wraps THREE.WebGLRenderer with consistent tone mapping, shadow setup,
 * pixel-ratio capping for stable 60 FPS, and automatic viewport resizing.
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  private readonly container: HTMLElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly stats: RenderStats = { calls: 0, triangles: 0 };

  private readonly onResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.webgl.setSize(width, height, false);
  };

  constructor(container: HTMLElement, camera: THREE.PerspectiveCamera) {
    this.container = container;
    this.camera = camera;

    this.webgl = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.05;
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.domElement.className = 'game-canvas';

    this.container.appendChild(this.webgl.domElement);
    this.onResize();
    window.addEventListener('resize', this.onResize);
  }

  public render(scene: THREE.Scene): void {
    this.webgl.render(scene, this.camera);
    this.stats.calls = this.webgl.info.render.calls;
    this.stats.triangles = this.webgl.info.render.triangles;
  }

  public getStats(): RenderStats {
    return this.stats;
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.webgl.dispose();
    if (this.webgl.domElement.parentElement === this.container) {
      this.container.removeChild(this.webgl.domElement);
    }
  }
}
