/**
 * viewer: three.js scene, cameras, controls, picking and overlays (plan: viewer module).
 * Knows nothing about the store or UI; the ui wires it up.
 *
 * Z is up, as in most CAD systems. Scene units are millimetres.
 */
import {
  AmbientLight,
  Box3,
  BoxGeometry,
  BufferAttribute,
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
  OrthographicCamera,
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
import { faceOfTriangle, type StepModel } from '../importers/stepModel';

const BACKGROUND = 0x161b22;
const MODEL_COLOR = 0x9fb2c6;
const EDGE_COLOR = 0x0b0f14;
const ISO_DIR = new Vector3(1, -1, 0.8).normalize();
const FIT_MARGIN = 1.3;

export type Projection = 'perspective' | 'ortho';
export type StandardView = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'iso';

/** Direction from the target to the camera for each standard view (Z up; front looks along +Y). */
const VIEW_DIRS: Record<StandardView, Vector3> = {
  front: new Vector3(0, -1, 0),
  back: new Vector3(0, 1, 0),
  left: new Vector3(-1, 0, 0),
  right: new Vector3(1, 0, 0),
  // Straight down/up, nudged so "up" on screen is +Y and orbiting stays stable.
  top: new Vector3(0, -1e-4, 1).normalize(),
  bottom: new Vector3(0, -1e-4, -1).normalize(),
  iso: ISO_DIR,
};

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
  readonly controls: OrbitControls;
  private readonly persp: PerspectiveCamera;
  private readonly ortho: OrthographicCamera;
  private active: PerspectiveCamera | OrthographicCamera;
  /** Half the visible height of the ortho view at zoom 1, mm. */
  private orthoHalfHeight = 50;
  /** Pickable model content (the demo box, or the imported part). */
  private content = new Group();
  private overlays = new Group();
  private helpers = new Group();
  private key = new DirectionalLight(0xffffff, 1.6);
  private raycaster = new Raycaster();
  private radius = 43;
  private center = new Vector3();
  private model: StepModel | null = null;
  private dirty = true;
  private frame = 0;
  private firstFrameDone = false;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private cameraListeners = new Set<() => void>();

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
    this.persp = new PerspectiveCamera(35, 1, 0.1, 100000);
    this.ortho = new OrthographicCamera(-50, 50, 50, -50, 0.1, 100000);
    for (const c of [this.persp, this.ortho]) c.up.set(0, 0, 1);
    this.active = this.ortho;

    // Soft fill plus a key light that follows the camera (updated each frame), so every face stays readable.
    this.scene.add(new AmbientLight(0xffffff, 0.35));
    this.scene.add(new HemisphereLight(0xdfe8f2, 0x30363d, 0.9));
    this.scene.add(this.key, this.key.target);
    this.scene.add(this.helpers, this.content, this.overlays);

    this.controls = new OrbitControls(this.active, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.15;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => {
      this.requestRender();
      this.cameraListeners.forEach((l) => l());
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.loop();
  }

  get camera(): PerspectiveCamera | OrthographicCamera {
    return this.active;
  }

  get projection(): Projection {
    return this.active === this.ortho ? 'ortho' : 'perspective';
  }

  /** Called whenever the camera moves (view cube sync). Returns an unsubscribe function. */
  onCameraChange(fn: () => void): () => void {
    this.cameraListeners.add(fn);
    return () => this.cameraListeners.delete(fn);
  }

  /** M1 placeholder content: a 50 mm cube (same size as the test-corpus cube). */
  showDemo(): void {
    this.clearContent();
    this.model = null;
    const size = 50;
    const geom = new BoxGeometry(size, size, size);
    const mesh = new Mesh(geom, modelMaterial(MODEL_COLOR));
    mesh.name = 'demo-box';
    const edges = new LineSegments(new EdgesGeometry(geom), edgeMaterial());
    this.content.add(mesh, edges);
    this.afterContentChange();
  }

  /** Show an imported STEP model: shaded B-rep faces with face-boundary edges. */
  showModel(model: StepModel): void {
    this.clearContent();
    this.model = model;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(model.positions, 3));
    g.setAttribute('normal', new BufferAttribute(model.normals, 3));
    g.setIndex(new BufferAttribute(model.indices, 1));

    // One material per distinct face color; faces without a color use the default.
    const materials: MeshStandardMaterial[] = [];
    const matIndex = new Map<string, number>();
    const materialFor = (r: number, gr: number, b: number) => {
      const key = r < 0 ? 'default' : `${r.toFixed(3)},${gr.toFixed(3)},${b.toFixed(3)}`;
      let i = matIndex.get(key);
      if (i === undefined) {
        i = materials.length;
        materials.push(modelMaterial(r < 0 ? MODEL_COLOR : new Color(r, gr, b).getHex()));
        matIndex.set(key, i);
      }
      return i;
    };
    for (let f = 0; f < model.faceFirstTri.length; f++) {
      const c = model.faceColors;
      g.addGroup(model.faceFirstTri[f] * 3, model.faceTriCount[f] * 3, materialFor(c[f * 3], c[f * 3 + 1], c[f * 3 + 2]));
    }
    g.computeBoundingSphere();
    const mesh = new Mesh(g, materials.length === 1 ? materials[0] : materials);
    mesh.name = 'step-model';

    const eg = new BufferGeometry();
    eg.setAttribute('position', new BufferAttribute(model.edges, 3));
    const edges = new LineSegments(eg, edgeMaterial());
    edges.name = 'step-edges';
    this.content.add(mesh, edges);
    this.afterContentChange();
  }

  /** Triangle and edge counts of what is shown (for tests and the files panel). */
  stats(): { triangles: number; edgeSegments: number; kind: 'demo' | 'model' | 'none' } {
    if (this.model) {
      return { triangles: this.model.stats.triangles, edgeSegments: this.model.stats.edgeSegments, kind: 'model' };
    }
    return { triangles: this.content.children.length ? 12 : 0, edgeSegments: 12, kind: this.content.children.length ? 'demo' : 'none' };
  }

  clearContent(): void {
    this.content.traverse((o) => disposeObject(o));
    this.content.clear();
    this.requestRender();
  }

  /** Re-frame the grid, triad and camera around new content. */
  private afterContentChange(): void {
    const box = new Box3().setFromObject(this.content);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new Sphere());
    this.radius = Math.max(sphere.radius, 1e-3);
    this.center.copy(sphere.center);

    this.helpers.traverse((o) => disposeObject(o));
    this.helpers.clear();
    const size = box.getSize(new Vector3());
    const extent = Math.max(size.x, size.y, 1e-3);
    const step = niceStep(extent / 5);
    const half = Math.ceil((extent * 1.5) / 2 / step) * step;
    const grid = new GridHelper(half * 2, Math.round((half * 2) / step), 0x3b4450, 0x262d36);
    grid.rotation.x = Math.PI / 2; // into the XY plane (Z up)
    grid.position.set(snap(sphere.center.x, step), snap(sphere.center.y, step), box.min.z - extent * 1e-4);
    const triadLen = Math.max(extent * 0.25, 1e-3);
    this.helpers.add(grid, triad(triadLen, new Vector3(box.min.x - triadLen * 0.6, box.min.y - triadLen * 0.6, box.min.z)));
    this.setView('iso');
  }

  /** Frame the content. Keeps the current view direction unless one is given. */
  fit(direction?: Vector3): void {
    const dir = direction?.clone().normalize() ?? this.active.position.clone().sub(this.controls.target).normalize();
    const aspect = this.aspect();
    this.controls.target.copy(this.center);

    const vFov = (this.persp.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const dist = (this.radius / Math.sin(Math.min(vFov, hFov) / 2)) * FIT_MARGIN;
    this.persp.position.copy(this.center).addScaledVector(dir, dist);
    this.persp.near = Math.max(dist / 1000, 1e-3);
    this.persp.far = dist * 100;
    this.persp.zoom = 1;
    this.persp.updateProjectionMatrix();

    this.orthoHalfHeight = this.radius * FIT_MARGIN * Math.max(1, 1 / aspect);
    this.placeOrtho(dir);
    this.ortho.zoom = 1;
    this.updateOrthoFrustum();

    this.controls.update();
    this.requestRender();
    this.cameraListeners.forEach((l) => l());
  }

  /** Look at the part from a standard direction, framed to fit. */
  setView(view: StandardView): void {
    this.fit(VIEW_DIRS[view]);
  }

  resetView(): void {
    this.setView('iso');
  }

  /** Switch between perspective and orthographic, keeping the view direction and apparent size. */
  setProjection(p: Projection): void {
    if (p === this.projection) return;
    const target = this.controls.target;
    const from = this.active;
    const dir = from.position.clone().sub(target).normalize();
    const tanHalf = Math.tan((this.persp.fov * Math.PI) / 360);
    if (p === 'ortho') {
      const dist = from.position.distanceTo(target);
      this.orthoHalfHeight = dist * tanHalf;
      this.ortho.zoom = 1;
      this.placeOrtho(dir);
      this.ortho.quaternion.copy(from.quaternion);
      this.updateOrthoFrustum();
      this.active = this.ortho;
    } else {
      const visibleHalf = this.orthoHalfHeight / this.ortho.zoom;
      const dist = visibleHalf / tanHalf;
      this.persp.position.copy(target).addScaledVector(dir, dist);
      this.persp.quaternion.copy(from.quaternion);
      this.persp.near = Math.max(dist / 1000, 1e-3);
      this.persp.far = Math.max(dist * 100, this.radius * 100);
      this.persp.zoom = 1;
      this.persp.updateProjectionMatrix();
      this.active = this.persp;
    }
    this.controls.object = this.active;
    this.controls.update();
    this.requestRender();
    this.cameraListeners.forEach((l) => l());
  }

  /** The ortho camera sits far back along the view direction, so near/far never clip the part. */
  private placeOrtho(dir: Vector3): void {
    const back = this.radius * 20;
    this.ortho.position.copy(this.controls.target).addScaledVector(dir, back);
    this.ortho.near = 0.01 * this.radius;
    this.ortho.far = back * 2 + this.radius * 40;
  }

  private updateOrthoFrustum(): void {
    const a = this.aspect();
    const h = this.orthoHalfHeight;
    this.ortho.left = -h * a;
    this.ortho.right = h * a;
    this.ortho.top = h;
    this.ortho.bottom = -h;
    this.ortho.updateProjectionMatrix();
  }

  /** Pick the model at client coordinates: the B-rep face under the pointer (M3 adds edges and vertices). */
  pick(clientX: number, clientY: number): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.active);
    const hit = this.raycaster.intersectObjects(this.content.children, true).find((h) => h.object instanceof Mesh);
    if (!hit || hit.faceIndex == null) return null;
    const id = this.model ? faceOfTriangle(this.model.faceFirstTri, hit.faceIndex) : Math.floor(hit.faceIndex / 2);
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

  private aspect(): number {
    return Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight);
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this.updateOrthoFrustum();
    this.requestRender();
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    this.controls.update(); // advances damping; fires 'change' while moving
    if (this.dirty) {
      this.dirty = false;
      // Key light above-right of the viewer, aimed at the orbit target.
      const cam = this.active;
      this.key.position.copy(cam.position).add(new Vector3(0.4, 0.3, 1).applyQuaternion(cam.quaternion).multiplyScalar(this.radius));
      this.key.target.position.copy(this.controls.target);
      this.renderer.render(this.scene, cam);
      if (!this.firstFrameDone) {
        this.firstFrameDone = true;
        this.container.dispatchEvent(new CustomEvent('viewer:firstframe', { bubbles: true }));
      }
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => disposeObject(o, true));
    sharedMaterials.clear();
    sharedEdgeMaterial = null;
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/**
 * Materials are shared and never disposed while the viewer lives: disposing the last material
 * that uses a shader program frees the program, and the next model would recompile it on the
 * main thread (60–120 ms), freezing the first frame. Keyed by color.
 */
const sharedMaterials = new Map<number, MeshStandardMaterial>();
let sharedEdgeMaterial: LineBasicMaterial | null = null;

function modelMaterial(color: number): MeshStandardMaterial {
  let m = sharedMaterials.get(color);
  if (!m) {
    m = newModelMaterial(color);
    m.userData.shared = true;
    sharedMaterials.set(color, m);
  }
  return m;
}

function edgeMaterial(): LineBasicMaterial {
  if (!sharedEdgeMaterial) {
    sharedEdgeMaterial = new LineBasicMaterial({ color: EDGE_COLOR });
    sharedEdgeMaterial.userData.shared = true;
  }
  return sharedEdgeMaterial;
}

function newModelMaterial(color: number): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.15,
    // Push faces back slightly so edge lines draw cleanly on top.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
}

/** 1, 2 or 5 times a power of ten. */
function niceStep(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-6))));
  const n = v / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
}

function snap(v: number, step: number): number {
  return Math.round(v / step) * step;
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

function disposeObject(o: Object3D, includeShared = false): void {
  type Mat = { dispose(): void; userData: { shared?: boolean } };
  const anyO = o as Object3D & { geometry?: BufferGeometry; material?: Mat | Mat[] };
  anyO.geometry?.dispose();
  const m = anyO.material;
  const drop = (x: Mat) => (includeShared || !x.userData.shared) && x.dispose();
  if (Array.isArray(m)) m.forEach(drop);
  else if (m) drop(m);
}
