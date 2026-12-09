/**
 * viewer: three.js scene, camera, controls, picking and overlays (plan: viewer module).
 * Knows nothing about the store or UI; the ui wires it up.
 *
 * Z is up, as in most CAD systems. Units are model units (mm for the demo box).
 */
import {
  AmbientLight,
  Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Float32BufferAttribute,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PickResult } from '../store/state';

const BACKGROUND = 0x161b22;
const ISO_DIR = new Vector3(1, -1, 0.8).normalize();

export function webgl2Available(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

export interface ViewerEvents {
  onContextLost?: () => void;
}

export class Viewer {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  /** Pickable model content (the demo box in M1, imported parts from M2). */
  private content = new Group();
  private overlays = new Group();
  private helpers = new Group();
  private raycaster = new Raycaster();
  private dirty = true;
  private frame = 0;
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(private readonly container: HTMLElement, events: ViewerEvents = {}) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(BACKGROUND);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-label', '3D view. Drag to orbit, right-drag or two fingers to pan, wheel or pinch to zoom.');
    canvas.setAttribute('role', 'img');
    canvas.dataset.testid = 'viewer-canvas';
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      events.onContextLost?.();
    });
    container.appendChild(canvas);

    this.scene.background = new Color(BACKGROUND);
    this.camera = new PerspectiveCamera(35, 1, 0.1, 100000);
    this.camera.up.set(0, 0, 1);

    // Lights: a soft ambient fill plus a key light that follows the camera, so every face stays readable.
    this.scene.add(new AmbientLight(0xffffff, 0.35));
    this.scene.add(new HemisphereLight(0xdfe8f2, 0x30363d, 0.9));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(0.4, 0.3, 1);
    this.camera.add(key);
    this.scene.add(this.camera);

    this.scene.add(this.helpers, this.content, this.overlays);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.15;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => this.requestRender());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  /** M1 stub content: a 50 mm cube (same size as the test-corpus cube) with an axis triad and grid. */
  showDemo(): void {
    this.clearContent();
    const size = 50;
    const geom = new BoxGeometry(size, size, size);
    const mesh = new Mesh(
      geom,
      new MeshStandardMaterial({
        color: 0x8ea4bb,
        roughness: 0.55,
        metalness: 0.15,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    mesh.name = 'demo-box';
    const edges = new LineSegments(new EdgesGeometry(geom), new LineBasicMaterial({ color: 0x0b0f14 }));
    this.content.add(mesh, edges);

    this.helpers.clear();
    const grid = new GridHelper(200, 20, 0x3b4450, 0x262d36);
    grid.rotation.x = Math.PI / 2; // into the XY plane (Z up)
    grid.position.z = -size / 2 - 0.01;
    // Axis triad on the grid, clear of the box, so orbiting shows which way X, Y and Z point.
    this.helpers.add(grid, triad(20, new Vector3(-size, -size, -size / 2)));

    this.fit(ISO_DIR);
  }

  clearContent(): void {
    this.content.traverse((o) => disposeObject(o));
    this.content.clear();
    this.requestRender();
  }

  /** Frame the content. Keeps the current view direction unless one is given. */
  fit(direction?: Vector3): void {
    const box = new Box3().setFromObject(this.content);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new Sphere());
    const dir =
      direction?.clone().normalize() ?? this.camera.position.clone().sub(this.controls.target).normalize();
    const vFov = (this.camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    // 1.3 leaves room around the part for the toolbar and loading card.
    const dist = (sphere.radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.3;
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.01, dist / 1000);
    this.camera.far = dist * 100;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  resetView(): void {
    this.fit(ISO_DIR);
  }

  /** Pick the model at client coordinates. M3 maps the hit to B-rep faces, edges and vertices. */
  pick(clientX: number, clientY: number): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.content.children, true).find((h) => h.object instanceof Mesh);
    if (!hit) return null;
    // BoxGeometry has 2 triangles per face; M3 replaces this with the importer's face ranges.
    const id = hit.faceIndex != null ? Math.floor(hit.faceIndex / 2) : -1;
    return { kind: 'face', id, point: [hit.point.x, hit.point.y, hit.point.z] };
  }

  /** Add a 3D overlay (dimension lines, balloons from M4/M8). Returns a function that removes it. */
  addOverlay(obj: Object3D): () => void {
    this.overlays.add(obj);
    this.requestRender();
    return () => {
      this.overlays.remove(obj);
      disposeObject(obj);
      this.requestRender();
    };
  }

  requestRender(): void {
    this.dirty = true;
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    this.controls.update(); // advances damping; fires 'change' while moving
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
      if (!this.firstFrameDone) {
        this.firstFrameDone = true;
        this.container.dispatchEvent(new CustomEvent('viewer:firstframe', { bubbles: true }));
      }
    }
  };
  private firstFrameDone = false;

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => disposeObject(o));
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function triad(length: number, origin: Vector3): LineSegments {
  const o = origin;
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new Float32BufferAttribute(
      [o.x, o.y, o.z, o.x + length, o.y, o.z, o.x, o.y, o.z, o.x, o.y + length, o.z, o.x, o.y, o.z, o.x, o.y, o.z + length],
      3,
    ),
  );
  // X red, Y green, Z blue.
  g.setAttribute('color', new Float32BufferAttribute([1, 0.3, 0.3, 1, 0.3, 0.3, 0.3, 0.85, 0.4, 0.3, 0.85, 0.4, 0.35, 0.55, 1, 0.35, 0.55, 1], 3));
  const line = new LineSegments(g, new LineBasicMaterial({ vertexColors: true }));
  line.name = 'axis-triad';
  return line;
}

function disposeObject(o: Object3D): void {
  const anyO = o as Object3D & { geometry?: BufferGeometry; material?: { dispose(): void } | { dispose(): void }[] };
  anyO.geometry?.dispose();
  const m = anyO.material;
  if (Array.isArray(m)) m.forEach((x) => x.dispose());
  else m?.dispose();
}
