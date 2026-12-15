/**
 * viewer: three.js scene, cameras, controls, picking and overlays (plan: viewer module).
 * Knows nothing about the store or UI; the ui wires it up.
 *
 * Z is up, as in most CAD systems. Scene units are millimetres.
 */
import {
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MOUSE,
  TOUCH,
  MeshStandardMaterial,
  Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Quaternion,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  Plane,
  PlaneGeometry,
  BackSide,
  FrontSide,
  DoubleSide,
  AlwaysStencilFunc,
  NotEqualStencilFunc,
  IncrementWrapStencilOp,
  DecrementWrapStencilOp,
  ReplaceStencilOp,
  type Intersection,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { PickResult, ViewSettings } from '../store/state';
import type { Dim, Value } from '../measure/measure';
import { faceOfTriangle, type StepModel } from '../importers/stepModel';
import { demoModel } from './demoModel';

const BACKGROUND = 0x161b22;
/** Theme colours (user request: themes). Set with Viewer.setPalette; defaults are the dark theme. */
const pal = { bg: BACKGROUND, model: 0x9fb2c6, edge: 0x0b0f14, wire: 0xc9d4e0, grid1: 0x3b4450, grid2: 0x262d36 };
const MODEL_COLOR = 0x9fb2c6; // key of the shared default-colour material; its colour follows the theme
const ISO_DIR = new Vector3(1, -1, 0.8).normalize();
const HIGHLIGHT = 0xffb02e;
const HOVER = 0xffd88a;
/** Second pick, and a datum. */
const HIGHLIGHT_B = 0x4fb3ff;
const HIGHLIGHT_DATUM = 0x3fb950;
const DIM_COLOR = 0x7ee0ff;
const AXIS_COLOR = 0x9aa7b4;

/** Drawn sizes, CSS pixels: edge lines and vertex dots. */
export const EDGE_PX = 2;
/** The filled cut face of a section (hatched over this colour). */
const CAP_COLOR = 0xe39a3b;
export const VERTEX_PX = 6;
/**
 * Pick zones, CSS pixels from the pointer to the item. With a mouse the zone is twice the drawn width
 * (half-width = drawn width): a 4 px band across a 2 px edge, a 12 px circle around a 6 px dot.
 * Touch keeps finger-sized zones.
 */
export const SNAP_PX = { mouse: { vertex: VERTEX_PX, edge: EDGE_PX }, touch: { vertex: 22, edge: 16 } };
export type PointerKind = 'mouse' | 'touch';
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

/** How long a view cube click takes to turn the camera (slow enough to follow, user request). */
const VIEW_ANIM_MS = 500;
/** Shape of the view turn's ease in and out: lower is quicker to start and stop, with a lower top speed. */
const VIEW_EASE_POWER = 1.5;

interface ViewState {
  t: Vector3;
  d: Vector3;
  h: number;
}

/** Spherical interpolation between unit directions. Opposite directions turn about the vertical axis. */
function slerpDir(a: Vector3, b: Vector3, e: number): Vector3 {
  const dot = Math.max(-1, Math.min(1, a.dot(b)));
  if (dot > 0.999999) return b.clone();
  let axis = a.clone().cross(b);
  let angle = Math.acos(dot);
  if (axis.lengthSq() < 1e-12) {
    // Front to back, say: go round the part, about Z (or about X between top and bottom).
    axis = Math.abs(a.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    angle = Math.PI;
  }
  return a.clone().applyAxisAngle(axis.normalize(), angle * e).normalize();
}

/** Which viewer draws into a canvas (picture export draws each view fresh, M13). */
export const viewerOfCanvas = new WeakMap<HTMLCanvasElement, Viewer>();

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
  /** The model point under the pointer when an orbit drag started: the view turns around it (null: around the target). */
  private pivot: Vector3 | null = null;
  private radius = 43;
  private center = new Vector3();
  private model: StepModel | null = null;
  private display: Omit<ViewSettings, 'projection'> = { edges: 'lines', colour: 'colour', style: 'solid' };
  /** The shown mesh's per-face colour materials, kept so "No colour" can switch back and forth. */
  private colourMaterials: MeshStandardMaterial[] | MeshStandardMaterial | null = null;
  private isDemo = false;
  private dirty = true;
  private frame = 0;
  private firstFrameDone = false;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private cameraListeners = new Set<() => void>();
  private highlight = new Group();
  private hover = new Group();
  private hoverKey = '';
  /** Dimension lines (M4), and their HTML labels kept over the canvas. */
  private dims = new Group();
  private labelLayer: HTMLDivElement;
  private labels: { el: HTMLDivElement; at: Vector3 }[] = [];
  /** Every fat-line material in use; they need the canvas size to draw at a fixed pixel width. */
  private lineMaterials = new Set<LineMaterial>();

  constructor(private readonly container: HTMLElement, events: ViewerEvents = {}) {
    Viewer.live++;
    this.renderer = new WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(pal.bg);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-label', '3D view. Drag to orbit, right-drag or two fingers to pan, wheel or pinch to zoom.');
    canvas.setAttribute('role', 'img');
    canvas.dataset.testid = 'viewer-canvas';
    viewerOfCanvas.set(canvas, this);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      events.onContextLost?.();
    });
    container.appendChild(canvas);

    this.scene.background = new Color(pal.bg);
    Viewer.all.add(this);
    this.persp = new PerspectiveCamera(35, 1, 0.1, 100000);
    this.ortho = new OrthographicCamera(-50, 50, 50, -50, 0.1, 100000);
    for (const c of [this.persp, this.ortho]) c.up.set(0, 0, 1);
    this.active = this.ortho;

    // Soft fill plus a key light that follows the camera (updated each frame), so every face stays readable.
    this.scene.add(new AmbientLight(0xffffff, 0.35));
    this.scene.add(new HemisphereLight(0xdfe8f2, 0x30363d, 0.9));
    this.scene.add(this.key, this.key.target);
    this.scene.add(this.helpers, this.content, this.overlays, this.hover, this.highlight, this.dims);
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'dim-labels';
    // Hidden while empty: a full-size layer over the WebGL canvas costs compositing time every frame.
    this.labelLayer.hidden = true;
    this.labelLayer.dataset.testid = 'dim-labels';
    container.appendChild(this.labelLayer);

    this.controls = new OrbitControls(this.active, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.15;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    // Grabbing the view stops a view-cube animation: the user's hand wins.
    this.controls.addEventListener('start', () => {
      this.anim = null;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
      this.cameraListeners.forEach((l) => l());
    });
    // Before OrbitControls sees the press (capture phase): an orbit that starts on the model turns
    // around the point under the pointer; one that starts off the model turns around the target as before.
    canvas.addEventListener('pointerdown', (e) => this.pickPivot(e), { capture: true });
    // OrbitControls also updates from its own pointer handlers, so every update gets the pivot correction.
    const update = this.controls.update.bind(this.controls);
    this.controls.update = (delta?: number | null) => {
      const q0 = this.active.quaternion.clone();
      const t0 = this.controls.target.clone();
      const changed = update(delta);
      this.turnAroundPivot(q0, t0);
      return changed;
    };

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

  /** The demo box: a 50 mm cube with real B-rep data, so edges, corners and faces pick like a part's. */
  showDemo(): void {
    this.showModel(demoModel());
    this.isDemo = true;
  }

  /** Show an imported STEP model: shaded B-rep faces with face-boundary edges. */
  showModel(model: StepModel): void {
    this.isDemo = false;
    this.setHighlight(null);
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
        // STEP COLOUR_RGB values are display (sRGB) colours.
        materials.push(modelMaterial(r < 0 ? MODEL_COLOR : new Color().setRGB(r, gr, b, SRGBColorSpace).getHex()));
        matIndex.set(key, i);
      }
      return i;
    };
    for (let f = 0; f < model.faceFirstTri.length; f++) {
      const c = model.faceColors;
      g.addGroup(model.faceFirstTri[f] * 3, model.faceTriCount[f] * 3, materialFor(c[f * 3], c[f * 3 + 1], c[f * 3 + 2]));
    }
    g.computeBoundingSphere();
    this.colourMaterials = materials.length === 1 ? materials[0] : materials;
    const mesh = new Mesh(g, this.colourMaterials);
    mesh.name = 'step-model';
    mesh.userData.faces = true;

    const edges = this.fatLines(model.edges, edgeMaterial(), 'step-edges');
    const vg = new BufferGeometry();
    vg.setAttribute('position', new Float32BufferAttribute(model.brep.vertices.flatMap((v) => v.point), 3));
    const vertices = new Points(vg, vertexMaterial());
    vertices.name = 'step-vertices';
    this.content.add(mesh, edges, vertices);
    this.applyDisplay();
    this.afterContentChange();
  }

  /** Triangle and edge counts of what is shown (for tests and the files panel). */
  stats(): { triangles: number; edgeSegments: number; kind: 'demo' | 'model' | 'none' } {
    if (!this.model) return { triangles: 0, edgeSegments: 0, kind: 'none' };
    return { triangles: this.model.stats.triangles, edgeSegments: this.model.stats.edgeSegments, kind: this.isDemo ? 'demo' : 'model' };
  }

  clearContent(): void {
    this.projCache = null;
    if (this.section) this.setSection(null); // its stencil meshes share the old model's geometry
    this.content.traverse((o) => {
      const mat = (o as { material?: unknown }).material;
      if (mat instanceof LineMaterial && !mat.userData.shared) this.lineMaterials.delete(mat);
      disposeObject(o);
    });
    this.content.clear();
    this.requestRender();
  }

  /** Re-frame the grid, triad and camera around new content. */
  /** Model only (user request): the grid, its arrows, picks, dimensions, balloons and kept points are hidden. */
  private showcase = false;
  setShowcase(on: boolean): void {
    this.showcase = on;
    for (const g of [this.helpers, this.overlays, this.hover, this.highlight, this.dims]) g.visible = !on;
    if (this.keptGroup) this.keptGroup.visible = !on;
    this.requestRender();
  }

  private kept: { id: number; p: [number, number, number] }[] = [];
  private keptGroup: Object3D | null = null;

  /** Points kept for measuring against (a radius's sharp corner): magenta dots, pickable like corners. */
  setKeptPoints(points: { id: number; p: [number, number, number] }[]): void {
    this.kept = points;
    if (this.keptGroup) {
      this.scene.remove(this.keptGroup);
      disposeObject(this.keptGroup);
      this.keptGroup = null;
    }
    if (points.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(points.flatMap((k) => k.p), 3));
      const pts = new Points(g, new PointsMaterial({ color: 0xff3df5, size: 11, sizeAttenuation: false, depthTest: false, map: dotTexture(), alphaTest: 0.5, transparent: true }));
      pts.name = 'kept-points';
      pts.renderOrder = 25;
      pts.visible = !this.showcase;
      this.keptGroup = pts;
      this.scene.add(pts);
    }
    this.requestRender();
  }

  // ---------------------------------------------------------------- section plane (user request)

  private box = new Box3();
  private section: Plane | null = null;
  /** Back and front faces of the model, counted in the stencil buffer: odd = inside the solid. */
  private stencilGroup = new Group();
  private cap: Mesh | null = null;

  /**
   * Cut the model with a plane. `n` is the plane's direction, `d` its position along it; the part
   * beyond (n·p > d) is hidden, or the part before with `flip`. The cut faces are filled.
   * Grid, dimensions, callouts and markers aren't cut. null: no section.
   */
  setSection(s: { n: readonly number[]; d: number; flip: boolean } | null): void {
    this.stencilGroup.clear();
    if (this.cap) {
      this.scene.remove(this.cap);
      this.cap.geometry.dispose();
      this.cap = null;
    }
    if (!s) {
      this.section = null;
      this.scene.remove(this.stencilGroup);
      this.requestRender();
      return;
    }
    const n = new Vector3(s.n[0], s.n[1], s.n[2]).normalize();
    this.section = s.flip ? new Plane(n.clone(), -s.d) : new Plane(n.clone().negate(), s.d);
    for (const m of this.facesOnly()) {
      for (const back of [true, false]) {
        const sm = new Mesh(m.geometry, stencilMaterial(back));
        sm.name = back ? 'section-back' : 'section-front';
        sm.renderOrder = -5;
        this.stencilGroup.add(sm);
      }
    }
    this.scene.add(this.stencilGroup);
    const size = Math.max(this.radius * 6, 1e-3);
    const cap = new Mesh(new PlaneGeometry(size, size), capMaterial());
    cap.name = 'section-cap';
    cap.renderOrder = -1;
    // The plane geometry faces +Z: turn it to the plane's normal, centred on the model.
    cap.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n);
    cap.position.copy(this.section.projectPoint(this.center, new Vector3()));
    cap.visible = this.display.style !== 'wireframe';
    this.cap = cap;
    this.scene.add(cap);
    this.requestRender();
  }

  /** Where a plane along `n` can sit: from the model's lowest to highest point along it. */
  sectionRange(n: readonly number[]): { min: number; max: number } {
    const v = new Vector3(n[0], n[1], n[2]).normalize();
    let min = Infinity, max = -Infinity;
    const b = this.box;
    if (b.isEmpty()) return { min: 0, max: 0 };
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const d = v.x * x + v.y * y + v.z * z;
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
    return { min, max };
  }

  /** Is a model point on the shown side of the section (or is there no section)? */
  private shown(p: Vector3, tol: number): boolean {
    return !this.section || this.section.distanceToPoint(p) >= -tol;
  }

  /**
   * The first face hit along the current ray that isn't cut away. With a section, a ray that meets
   * the inside of the solid first is on the filled cut face: that's an occluder at the plane (cap).
   */
  private firstHit(tol: number): (Intersection & { cap?: boolean }) | undefined {
    if (!this.section) return this.raycaster.intersectObjects(this.facesOnly(), false)[0];
    const backs = this.stencilGroup.children.filter((o) => o.name === 'section-back');
    for (const h of this.raycaster.intersectObjects([...this.facesOnly(), ...backs], false)) {
      if (!this.shown(h.point, tol)) continue;
      if (h.object.name === 'section-back') {
        const d = this.raycaster.ray.distanceToPlane(this.section);
        return { ...h, distance: d ?? h.distance, cap: true };
      }
      return h;
    }
    return undefined;
  }

  /**
   * Render. With a section: first the model (cut, counting inside/outside in the stencil), then,
   * uncut, the filled cut faces where the stencil says "inside", and the grid, dimensions and markers.
   */
  private draw(cam: PerspectiveCamera | OrthographicCamera): void {
    if (!this.section) {
      this.renderer.render(this.scene, cam);
      return;
    }
    const kids = this.scene.children;
    const was = kids.map((o) => o.visible);
    const cut = new Set<Object3D>([this.content, this.hover, this.highlight, this.stencilGroup]);
    const only = (first: boolean) =>
      kids.forEach((o, i) => {
        if (!(o as { isLight?: boolean }).isLight) o.visible = was[i] && cut.has(o) === first;
      });
    only(true);
    this.renderer.clippingPlanes = [this.section];
    this.renderer.render(this.scene, cam);
    only(false);
    this.renderer.clippingPlanes = [];
    const auto = this.renderer.autoClear;
    // A colour background clears the screen on every render, even without autoClear: none this pass.
    const bg = this.scene.background;
    this.scene.background = null;
    this.renderer.autoClear = false;
    this.renderer.render(this.scene, cam);
    this.renderer.autoClear = auto;
    this.scene.background = bg;
    kids.forEach((o, i) => (o.visible = was[i]));
  }

  private originAt: [number, number, number] | null = null;
  private gridTriad: LineSegments | null = null;
  private originMarker: Object3D | null = null;

  /**
   * Mark the zero point (user request): short X, Y, Z axis lines (red, green, blue) drawn over the
   * model, sized to the part. Null removes it.
   */
  setOrigin(p: readonly number[] | null): void {
    this.originAt = p ? [p[0], p[1], p[2]] : null;
    this.drawOrigin();
  }

  private drawOrigin(): void {
    if (this.originMarker) {
      this.scene.remove(this.originMarker);
      disposeObject(this.originMarker);
      this.originMarker = null;
    }
    if (this.gridTriad) this.gridTriad.visible = !this.originAt;
    if (!this.originAt || this.drawingMode) return this.requestRender();
    const m = triad(Math.max(this.radius * 0.18, 1e-3), new Vector3(...this.originAt));
    m.name = 'zero-marker';
    m.renderOrder = 10;
    m.traverse((o) => {
      const mat = (o as Mesh).material as LineBasicMaterial | undefined;
      if (mat) {
        mat.depthTest = false;
        mat.transparent = true;
      }
    });
    this.originMarker = m;
    this.scene.add(m);
    this.requestRender();
  }

  private afterContentChange(): void {
    const box = new Box3().setFromObject(this.content);
    if (box.isEmpty()) return;
    this.box = box;
    const sphere = box.getBoundingSphere(new Sphere());
    this.radius = Math.max(sphere.radius, 1e-3);
    this.drawOrigin();
    this.center.copy(sphere.center);

    this.helpers.traverse((o) => disposeObject(o));
    this.helpers.clear();
    const size = box.getSize(new Vector3());
    const extent = Math.max(size.x, size.y, 1e-3);
    const step = niceStep(extent / 5);
    const half = Math.ceil((extent * 1.5) / 2 / step) * step;
    const grid = new GridHelper(half * 2, Math.round((half * 2) / step), pal.grid1, pal.grid2);
    this.gridSpec = { half, step, z: box.min.z - extent * 1e-4, x: snap(sphere.center.x, step), y: snap(sphere.center.y, step) };
    grid.rotation.x = Math.PI / 2; // into the XY plane (Z up)
    grid.position.set(snap(sphere.center.x, step), snap(sphere.center.y, step), box.min.z - extent * 1e-4);
    const triadLen = Math.max(extent * 0.25, 1e-3);
    // Direction arrows by the grid, only when there's no zero marker: one origin on screen, ever (user request).
    this.gridTriad = triad(triadLen, new Vector3(box.min.x - triadLen * 0.6, box.min.y - triadLen * 0.6, box.min.z));
    this.gridTriad.visible = !this.originAt;
    this.helpers.add(grid, this.gridTriad);
    this.setView('iso');
  }

  /** Frame the content. Keeps the current view direction unless one is given. */
  fit(direction?: Vector3): void {
    const dir = direction?.clone().normalize() ?? this.active.position.clone().sub(this.controls.target).normalize();
    const aspect = this.aspect();
    this.pivot = null;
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

  /**
   * Look at the part from a standard direction, framed to fit. With `animate` (view cube clicks),
   * the camera turns there smoothly so the eye can follow the rotation (user request).
   */
  setView(view: StandardView, opts: { animate?: boolean } = {}): void {
    if (opts.animate) this.animateTo(VIEW_DIRS[view]);
    else this.fit(VIEW_DIRS[view]);
  }

  resetView(): void {
    this.setView('iso');
  }

  /** Look along any direction (view cube corners and edges), framed to fit. Straight up/down is nudged like Top. */
  setViewDir(d: [number, number, number], opts: { animate?: boolean } = {}): void {
    const v = new Vector3(...d).normalize();
    if (Math.abs(v.z) > 0.9999) v.set(0, -1e-4, Math.sign(v.z)).normalize();
    if (opts.animate) this.animateTo(v);
    else this.fit(v);
  }

  /**
   * Look from a direction and frame the given points tightly: their outline as seen from there fills
   * the canvas (with a small margin), whatever the canvas's shape. Drawing views use this; the 3D
   * view's Fit uses the bounding sphere so turning the part never clips it.
   */
  fitTight(d: readonly number[], points: ArrayLike<number>, margin = 1.08): void {
    this.setViewDir([d[0], d[1], d[2]]);
    const cam = this.active;
    cam.updateMatrixWorld();
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = new Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    const t = this.controls.target;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    // Every vertex for small meshes; an even sample for big ones (the outline is still found well).
    const n = points.length / 3;
    const stride = Math.max(1, Math.floor(n / 60000));
    for (let i = 0; i < n; i += stride) {
      const px = points[i * 3] - t.x;
      const py = points[i * 3 + 1] - t.y;
      const pz = points[i * 3 + 2] - t.z;
      const u = px * right.x + py * right.y + pz * right.z;
      const v = px * up.x + py * up.y + pz * up.z;
      if (u < x0) x0 = u;
      if (u > x1) x1 = u;
      if (v < y0) y0 = v;
      if (v > y1) y1 = v;
    }
    if (!Number.isFinite(x0)) return;
    const aspect = Math.max(1e-3, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    const h = Math.max((y1 - y0) / 2, (x1 - x0) / 2 / aspect, this.radius * 1e-3) * margin;
    const centre = t.clone().addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    const dir = cam.position.clone().sub(t).normalize();
    this.placeState({ t: centre, d: dir, h });
  }

  /** Turn orbit, pan and zoom by touch or mouse on or off (the loupe takes over a long press). */
  setControlsEnabled(on: boolean): void {
    this.controls.enabled = on;
  }

  private loupeTarget: WebGLRenderTarget | null = null;
  private loupePixels: Uint8Array | null = null;

  /**
   * M11 magnifier: draw the real scene around a screen point, `zoom` times larger, into a 2D canvas
   * (its width/height in device pixels). Same camera, same objects, just a narrower window.
   */
  renderLoupe(clientX: number, clientY: number, out: HTMLCanvasElement, zoom = 3): void {
    const r = this.container.getBoundingClientRect();
    const W = out.width;
    const H = out.height;
    if (!W || !H || !r.width || !r.height) return;
    if (!this.loupeTarget || this.loupeTarget.width !== W || this.loupeTarget.height !== H) {
      this.loupeTarget?.dispose();
      this.loupeTarget = new WebGLRenderTarget(W, H, { samples: 4, stencilBuffer: true });
      this.loupeTarget.texture.colorSpace = SRGBColorSpace;
      this.loupePixels = new Uint8Array(W * H * 4);
    }
    const cssW = out.clientWidth || W;
    const cssH = out.clientHeight || H;
    const sw = cssW / zoom;
    const sh = cssH / zoom;
    const cam = this.active.clone() as typeof this.active;
    cam.setViewOffset(r.width, r.height, clientX - r.left - sw / 2, clientY - r.top - sh / 2, sw, sh);
    cam.updateProjectionMatrix();
    // Lines keep their on-screen width in the magnified picture.
    this.lineMaterials.forEach((m) => m.resolution.set(W, H));
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.loupeTarget);
    this.draw(cam);
    this.renderer.readRenderTargetPixels(this.loupeTarget, 0, 0, W, H, this.loupePixels!);
    this.renderer.setRenderTarget(prev);
    this.prepareLines();
    // WebGL rows run bottom-up: flip into the 2D canvas.
    const img = new ImageData(W, H);
    const px = this.loupePixels!;
    for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    out.getContext('2d')!.putImageData(img, 0, 0);
  }

  /** Call when the user pans, zooms or turns the view (returns an off function). */
  onUserMove(fn: () => void): () => void {
    this.controls.addEventListener('start', fn);
    return () => this.controls.removeEventListener('start', fn);
  }

  /** A view-change animation in progress (view cube clicks). */
  private anim: { from: ViewState; to: ViewState; start: number } | null = null;

  /** True while the camera is turning to a view (tests wait for it). */
  get animating(): boolean {
    return this.anim !== null;
  }

  /** Where the camera is now: orbit target, direction from the target, and visible half-height. */
  private viewState(): ViewState {
    const t = this.controls.target.clone();
    const d = this.active.position.clone().sub(t).normalize();
    const tanHalf = Math.tan((this.persp.fov * Math.PI) / 360);
    const h = this.active === this.ortho ? this.orthoHalfHeight / this.ortho.zoom : this.persp.position.distanceTo(t) * tanHalf;
    return { t, d, h };
  }

  /** Put both cameras at a view state, keeping the current projection. */
  private placeState(v: ViewState): void {
    const tanHalf = Math.tan((this.persp.fov * Math.PI) / 360);
    const dist = v.h / tanHalf;
    this.pivot = null;
    this.controls.target.copy(v.t);
    this.persp.position.copy(v.t).addScaledVector(v.d, dist);
    this.persp.near = Math.max(dist / 1000, 1e-3);
    this.persp.far = Math.max(dist * 100, this.radius * 100);
    this.persp.zoom = 1;
    this.persp.updateProjectionMatrix();
    this.orthoHalfHeight = v.h;
    this.ortho.zoom = 1;
    this.placeOrtho(v.d);
    this.updateOrthoFrustum();
    this.controls.update();
    this.requestRender();
    this.cameraListeners.forEach((l) => l());
  }

  /** Turn smoothly to a direction, framed to fit (instant when the user prefers reduced motion). */
  private animateTo(dir: Vector3): void {
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      this.anim = null;
      this.fit(dir);
      return;
    }
    const from = this.viewState();
    this.fit(dir); // the end state, computed the same way as an instant view change
    const to = this.viewState();
    this.placeState(from);
    this.anim = { from, to, start: performance.now() };
    this.requestRender();
  }

  /**
   * Turn smoothly to a saved view (a callout's view, a named view), or to the corner view framed to
   * fit ('iso'). Keeps the current projection; instant with reduced motion.
   */
  flyTo(v: { cam: [number, number, number]; target: [number, number, number] } | 'iso'): void {
    if (v === 'iso') return this.animateTo(VIEW_DIRS.iso.clone());
    const t = new Vector3(...v.target);
    const off = new Vector3(...v.cam).sub(t);
    const dist = off.length();
    if (!(dist > 0) || !Number.isFinite(dist)) return;
    const to: ViewState = { t, d: off.normalize(), h: dist * Math.tan((this.persp.fov * Math.PI) / 360) };
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      this.anim = null;
      this.placeState(to);
      return;
    }
    this.anim = { from: this.viewState(), to, start: performance.now() };
    this.requestRender();
  }

  // ---------------------------------------------------------------- callout balloons (M8)

  private calloutLayer: HTMLDivElement | null = null;
  private leaderSvg: SVGSVGElement | null = null;
  private balloons: { el: HTMLElement; line: SVGLineElement; at: Vector3; off: { x: number; y: number } }[] = [];

  /**
   * Draw numbered callout balloons with leader lines to their anchors, as HTML over the canvas
   * (crisp and tappable at any zoom). Each balloon sits up and to the right of its anchor on
   * screen, so it lands where its author saw it when the camera is at the callout's view.
   */
  setCallouts(
    items: { id: string; n: number; anchor: [number, number, number]; severity: string; selected: boolean; by: string; label: string; offset?: [number, number]; text?: string[]; variant?: 'pill' | 'box' }[],
    onPick: (id: string) => void,
    onMove?: (id: string, offset: [number, number]) => void,
    onAction?: (id: string, action: 'edit' | 'delete') => void,
  ): void {
    if (!this.calloutLayer) {
      this.calloutLayer = document.createElement('div');
      this.calloutLayer.className = 'callout-layer';
      this.calloutLayer.dataset.testid = 'callout-layer';
      this.leaderSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this.leaderSvg.setAttribute('class', 'callout-leaders');
      this.calloutLayer.appendChild(this.leaderSvg);
      this.container.appendChild(this.calloutLayer);
    }
    this.balloons.forEach((b) => {
      b.el.remove();
      b.line.remove();
    });
    this.balloons = items.map((it) => {
      // Not a <button>: a selected balloon holds its own Edit and Delete buttons.
      const el = document.createElement('div') as HTMLDivElement & HTMLButtonElement;
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.addEventListener('keydown', (e) => {
        if (e.target === el && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onPick(it.id);
        }
      });
      el.className = `balloon sev-${it.severity}${it.selected ? ' selected' : ''}${it.by === 'machinist' ? ' by-machinist' : ''}`;
      if (it.text?.length) {
        // The number and the callout's name as text, in one piece that drags as one:
        // a box on drawings, a pill in the 3D view.
        el.classList.add('with-text', it.variant === 'pill' ? 'pill' : 'box');
        const n = document.createElement('span');
        n.className = 'b-n';
        n.textContent = String(it.n);
        const t = document.createElement('span');
        t.className = 'b-text';
        for (const line of it.text) {
          const l = document.createElement('span');
          l.textContent = line;
          t.appendChild(l);
        }
        el.append(n, t);
      } else el.textContent = String(it.n);
      if (it.selected && onAction) {
        // Selected: Edit and Delete (Delete asks once more).
        const bar = document.createElement('span');
        bar.className = 'b-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'b-act';
        edit.textContent = '✎ Edit';
        edit.dataset.testid = `bubble-edit-${it.n}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'b-act danger';
        del.textContent = '🗑';
        del.title = 'Delete this callout';
        del.setAttribute('aria-label', `Delete callout ${it.n}`);
        del.dataset.testid = `bubble-delete-${it.n}`;
        let armed = 0;
        for (const b of [edit, del]) b.addEventListener('pointerdown', (e) => e.stopPropagation());
        edit.addEventListener('click', (e) => {
          e.stopPropagation();
          onAction(it.id, 'edit');
        });
        del.addEventListener('click', (e) => {
          e.stopPropagation();
          if (armed) {
            clearTimeout(armed);
            onAction(it.id, 'delete');
            return;
          }
          del.textContent = 'Delete?';
          del.classList.add('armed');
          armed = window.setTimeout(() => {
            armed = 0;
            del.textContent = '🗑';
            del.classList.remove('armed');
          }, 3000);
        });
        bar.append(edit, del);
        el.appendChild(bar);
      }
      el.title = it.label;
      el.setAttribute('aria-label', `Callout ${it.n}: ${it.label}`);
      el.dataset.testid = `balloon-${it.n}`;
      const b = { el, line: null as unknown as SVGLineElement, at: new Vector3(...it.anchor), off: { x: it.offset?.[0] ?? Viewer.BALLOON_OFFSET.x, y: it.offset?.[1] ?? Viewer.BALLOON_OFFSET.y } };
      // Drag to move the balloon (its leader follows); a tap without moving selects it.
      let drag: { id: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
      let suppressClick = false;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); // taps on a balloon are not taps on the model
        if (!onMove) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: b.off.x, oy: b.off.y, moved: false };
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        el.classList.add('dragging');
        b.off = { x: drag.ox + dx, y: drag.oy + dy };
        this.placeBalloons();
      });
      const end = (e: PointerEvent) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (drag.moved) {
          suppressClick = true;
          el.classList.remove('dragging');
          onMove?.(it.id, [Math.round(b.off.x), Math.round(b.off.y)]);
        }
        drag = null;
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest('.b-actions')) return;
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        onPick(it.id);
      });
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', `leader sev-${it.severity}${it.selected ? ' selected' : ''}`);
      this.leaderSvg!.appendChild(line);
      this.calloutLayer!.appendChild(el);
      b.line = line;
      return b;
    });
    this.calloutLayer.hidden = items.length === 0;
    this.requestRender();
  }

  /** Screen offset of a balloon from its anchor, px (up and to the right). */
  private static BALLOON_OFFSET = { x: 34, y: -34 };

  private placeBalloons(): void {
    if (!this.balloons.length) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const v = new Vector3();
    // Where each balloon would go, kept inside the view.
    const spots = this.balloons.map((b) => {
      const o = b.off;
      v.copy(b.at).project(this.active);
      const off = v.z < -1 || v.z > 1;
      const ax = ((v.x + 1) / 2) * w;
      const ay = ((1 - v.y) / 2) * h;
      const hw = b.el.offsetWidth / 2;
      const hh = b.el.offsetHeight / 2;
      const bx = hw * 2 < w ? Math.min(w - hw - 2, Math.max(hw + 2, ax + o.x)) : ax + o.x;
      const by = hh * 2 < h ? Math.min(h - hh - 2, Math.max(hh + 2, ay + o.y)) : ay + o.y;
      return { b, off, ax, ay, bx, by, hw, hh };
    });
    // Balloons that land on each other (named ones are wide) are moved down or up until they don't.
    const shown = spots.filter((s) => !s.off).sort((p, q) => p.by - q.by);
    for (let i = 0; i < shown.length; i++) {
      let tries = 0;
      for (let j = 0; j < i; j++) {
        const a = shown[j];
        const c = shown[i];
        if (Math.abs(a.bx - c.bx) < a.hw + c.hw + 2 && Math.abs(a.by - c.by) < a.hh + c.hh + 2) {
          const down = a.by + a.hh + c.hh + 4;
          c.by = down + c.hh <= h ? down : Math.max(c.hh + 2, a.by - a.hh - c.hh - 4);
          if (++tries > 50) break;
          j = -1; // check again against all placed so far
        }
      }
    }
    for (const s of spots) {
      s.b.el.style.display = s.off ? 'none' : '';
      s.b.line.style.display = s.off ? 'none' : '';
      s.b.el.style.transform = `translate(${s.bx}px, ${s.by}px) translate(-50%, -50%)`;
      s.b.line.setAttribute('x1', String(s.ax));
      s.b.line.setAttribute('y1', String(s.ay));
      s.b.line.setAttribute('x2', String(s.bx));
      s.b.line.setAttribute('y2', String(s.by));
    }
  }

  private stepAnimation(now: number): void {
    const a = this.anim;
    if (!a) return;
    const k = Math.min(1, (now - a.start) / VIEW_ANIM_MS);
    // Ease in and out. Power 1.5 (was 3): speeds up and slows down sooner, with half the top speed (user request).
    const e = k < 0.5 ? Math.pow(2 * k, VIEW_EASE_POWER) / 2 : 1 - Math.pow(2 - 2 * k, VIEW_EASE_POWER) / 2;
    this.placeState({ t: a.from.t.clone().lerp(a.to.t, e), d: slerpDir(a.from.d, a.to.d, e), h: a.from.h + (a.to.h - a.from.h) * e });
    if (k >= 1) this.anim = null;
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

  /**
   * The current view, to save in a package (spec: Manifest "views"). For an orthographic view,
   * `cam` is where a perspective camera would show the part at the same size.
   */
  savedView(): { cam: [number, number, number]; target: [number, number, number]; ortho: boolean } {
    const t = this.controls.target;
    const dir = this.active.position.clone().sub(t).normalize();
    const tanHalf = Math.tan((this.persp.fov * Math.PI) / 360);
    const dist = this.active === this.ortho ? this.orthoHalfHeight / this.ortho.zoom / tanHalf : this.persp.position.distanceTo(t);
    const cam = t.clone().addScaledVector(dir, dist);
    const r = (n: number) => Math.round(n * 1e4) / 1e4; // 0.1 µm: plenty, and shorter links
    return { cam: [r(cam.x), r(cam.y), r(cam.z)], target: [r(t.x), r(t.y), r(t.z)], ortho: this.active === this.ortho };
  }

  /** Restore a saved view (after the model is shown). */
  applySavedView(v: { cam: [number, number, number]; target: [number, number, number]; ortho: boolean }): void {
    const target = new Vector3(...v.target);
    const off = new Vector3(...v.cam).sub(target);
    const dist = off.length();
    if (!(dist > 0) || !Number.isFinite(dist)) return;
    const dir = off.normalize();
    this.pivot = null;
    this.controls.target.copy(target);
    const tanHalf = Math.tan((this.persp.fov * Math.PI) / 360);
    this.persp.position.copy(target).addScaledVector(dir, dist);
    this.persp.near = Math.max(dist / 1000, 1e-3);
    this.persp.far = Math.max(dist * 100, this.radius * 100);
    this.persp.zoom = 1;
    this.persp.updateProjectionMatrix();
    this.orthoHalfHeight = dist * tanHalf;
    this.ortho.zoom = 1;
    this.placeOrtho(dir);
    this.updateOrthoFrustum();
    this.active = v.ortho ? this.ortho : this.persp;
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

  /** The shaded faces mesh only. (Thick edge lines are Mesh subclasses too, so match on the tag, not the type.) */
  private facesOnly(): Mesh[] {
    return this.content.children.filter(isFaces) as Mesh[];
  }

  /** Lines or smooth, colour or grey, solid or wireframe (spec V-4 and the display menu). */
  setDisplay(d: Omit<ViewSettings, 'projection'>): void {
    this.display = { ...d };
    this.applyDisplay();
  }

  get displaySettings(): Omit<ViewSettings, 'projection'> {
    return this.display;
  }

  private applyDisplay(): void {
    if (this.drawingMode) return; // drawing views keep their own look
    const wire = this.display.style === 'wireframe';
    if (this.cap) this.cap.visible = !wire;
    // With no faces behind them, dark edges would vanish into the background: draw them light.
    edgeMaterial().color.setHex(wire ? pal.wire : pal.edge);
    vertexMaterial().color.setHex(wire ? pal.wire : pal.edge);
    for (const o of this.content.children) {
      if (isFaces(o)) {
        o.visible = !wire;
        o.material = this.display.colour === 'colour' && this.colourMaterials ? this.colourMaterials : modelMaterial(MODEL_COLOR);
      } else {
        // Edge lines and corner dots: hidden in smooth mode, always shown in wireframe.
        o.visible = wire || this.display.edges === 'lines';
      }
    }
    this.projCache = null;
    this.requestRender();
  }

  /** Line segments drawn EDGE_PX wide (WebGL lines are always 1 px, so these are screen-space quads). */
  private fatLines(positions: ArrayLike<number>, mat: LineMaterial, name: string): LineSegments2 {
    const g = new LineSegmentsGeometry();
    g.setPositions(Array.from(positions));
    mat.resolution.set(this.container.clientWidth, this.container.clientHeight);
    this.lineMaterials.add(mat);
    const line = new LineSegments2(g, mat);
    line.name = name;
    return line;
  }

  /** Preview of what a click would pick (mouse hover). Cleared when it matches the selection. */
  setHover(pick: PickResult | null, picked: PickResult | PickResult[] | null = null): void {
    const same = (a: PickResult | null, b: PickResult | null) => !!a && !!b && a.kind === b.kind && a.id === b.id;
    const list = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
    const k = pick && !list.some((p) => same(pick, p)) ? `${pick.kind}:${pick.id}` : '';
    if (k === this.hoverKey) return;
    this.hoverKey = k;
    this.fillPickGroup(this.hover, k ? pick : null, HOVER, 0.3, 4, 12, 'hover-highlight');
    this.renderer.domElement.style.cursor = k ? 'pointer' : '';
  }

  /** The imported model shown now (null for the demo box). */
  currentModel(): StepModel | null {
    return this.model;
  }

  /** Screen positions of edge segment ends and vertices, reused until the camera or size changes. */
  private projCache: { seg: Float32Array; vtx: Float32Array; key: string } | null = null;

  private projected(rect: DOMRect): { seg: Float32Array; vtx: Float32Array } {
    const m = this.model!;
    const cam = this.active;
    const k = `${rect.left},${rect.top},${rect.width},${rect.height},${cam.matrixWorld.elements.join(',')},${cam.projectionMatrix.elements.join(',')}`;
    if (this.projCache?.key === k) return this.projCache;
    const v = new Vector3();
    const proj = (src: ArrayLike<number>, n: number) => {
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        v.set(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]).project(cam);
        out[i * 3] = ((v.x + 1) / 2) * rect.width + rect.left;
        out[i * 3 + 1] = ((1 - v.y) / 2) * rect.height + rect.top;
        out[i * 3 + 2] = v.z;
      }
      return out;
    };
    const vflat = new Float32Array(m.brep.vertices.length * 3);
    m.brep.vertices.forEach((vx, i) => vflat.set(vx.point, i * 3));
    this.projCache = { seg: proj(m.edges, m.edges.length / 3), vtx: proj(vflat, m.brep.vertices.length), key: k };
    return this.projCache;
  }

  /**
   * Pick at client coordinates (plan: pick(x, y) → {kind, id, point}).
   * Order: the nearest visible vertex within the snap radius, else the nearest visible edge, else the
   * face under the pointer. In a face narrower than the snap zone (a fillet band, a countersink ring),
   * an edge wins only when the pointer is clearly nearer to it than to the face's other side, so the
   * middle of the band picks the face. Ids are B-rep ids.
   */
  pick(clientX: number, clientY: number, pointer: PointerKind = 'mouse', allow: readonly PickResult['kind'][] = ['vertex', 'edge', 'face']): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const toNdc = (x: number, y: number) => new Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.active.updateMatrixWorld();
    this.raycaster.setFromCamera(toNdc(clientX, clientY), this.active);
    // In wireframe no faces are drawn: nothing picks or hides behind them.
    const wire = this.display.style === 'wireframe';
    const tolCut = Math.max(this.radius * 2e-3, 1e-4);
    const hit0 = wire ? undefined : this.firstHit(tolCut);
    // On a filled cut face: it isn't a model face, but it hides what's behind it.
    const faceHit = hit0?.cap ? undefined : hit0;
    const m = this.model;
    const hitFace = m && faceHit?.faceIndex != null ? faceOfTriangle(m.faceFirstTri, faceHit.faceIndex) : -1;

    // Kept points first (they're what the user came back to measure against), wherever a corner fits.
    if (this.kept.length && (allow.includes('vertex') || allow.includes('point'))) {
      const snapK = SNAP_PX[pointer].vertex * 1.2;
      let bestK: { d: number; k: { id: number; p: [number, number, number] } } | null = null;
      for (const k of this.kept) {
        const q = new Vector3(...k.p).project(this.active);
        if (q.z < -1 || q.z > 1) continue;
        const d = Math.hypot(rect.left + ((q.x + 1) / 2) * rect.width - clientX, rect.top + ((1 - q.y) / 2) * rect.height - clientY);
        if (d <= snapK && (!bestK || d < bestK.d)) bestK = { d, k };
      }
      if (bestK) return { kind: 'point', id: bestK.k.id, point: [bestK.k.p[0], bestK.k.p[1], bestK.k.p[2]] };
    }

    if (m) {
      const snap = SNAP_PX[pointer];
      const { seg, vtx } = this.projected(rect);
      const tol = Math.max(this.radius * 2e-3, 1e-4);
      // Is a model point visible from the camera (not behind another face)?
      const visible = (pt: Vector3, sx: number, sy: number) => {
        if (wire) return true;
        if (!this.shown(pt, tol)) return false; // cut away
        this.raycaster.setFromCamera(toNdc(sx, sy), this.active);
        const first = this.firstHit(tol);
        return !first || this.raycaster.ray.origin.distanceTo(pt) <= first.distance + tol;
      };

      // Vertices.
      let best: { d: number; id: number } | null = null;
      for (let i = 0; allow.includes('vertex') && i < m.brep.vertices.length; i++) {
        const z = vtx[i * 3 + 2];
        if (z < -1 || z > 1) continue;
        const d = Math.hypot(vtx[i * 3] - clientX, vtx[i * 3 + 1] - clientY);
        if (d <= snap.vertex && (!best || d < best.d)) {
          const p = m.brep.vertices[i].point;
          if (visible(new Vector3(p[0], p[1], p[2]), vtx[i * 3], vtx[i * 3 + 1])) best = { d, id: i };
        }
      }

      // Edges: distance from the pointer to each projected segment, per edge.
      const near = new Map<number, { d: number; seg: number; t: number }>();
      const reach = snap.edge * 3;
      for (let i = 0; i < m.edgeOfSegment.length; i++) {
        const ax = seg[i * 6], ay = seg[i * 6 + 1], az = seg[i * 6 + 2];
        const bx = seg[i * 6 + 3], by = seg[i * 6 + 4], bz = seg[i * 6 + 5];
        if ((az < -1 || az > 1) && (bz < -1 || bz > 1)) continue;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((clientX - ax) * dx + (clientY - ay) * dy) / len2)) : 0;
        const d = Math.hypot(ax + t * dx - clientX, ay + t * dy - clientY);
        if (d > reach) continue;
        const id = m.edgeOfSegment[i];
        const cur = near.get(id);
        if (!cur || d < cur.d) near.set(id, { d, seg: i, t });
      }
      // The model point under a screen position on a segment. Interpolating by the screen fraction is
      // exact only in ortho: in perspective a segment running towards the camera is foreshortened, and
      // that point would sit further along the edge, behind the face, so the edge failed the visibility
      // check (user report: edges nearest the camera unpickable in Persp). Take the point on the segment
      // closest to the ray through the screen position instead, exact in both projections.
      const pointOf = (n: { seg: number; t: number }, sx: number, sy: number) => {
        const e = m.edges, i = n.seg;
        const a = new Vector3(e[i * 6], e[i * 6 + 1], e[i * 6 + 2]);
        const b = new Vector3(e[i * 6 + 3], e[i * 6 + 4], e[i * 6 + 5]);
        if (this.active === this.ortho) return a.lerp(b, n.t);
        this.raycaster.setFromCamera(toNdc(sx, sy), this.active);
        const onSeg = new Vector3();
        this.raycaster.ray.distanceSqToSegment(a, b, undefined, onSeg);
        return onSeg;
      };
      let bestE: { d: number; id: number; p: Vector3 } | null = null;
      for (const [id, n] of allow.includes('edge') ? [...near.entries()].sort((a, b) => a[1].d - b[1].d) : []) {
        if (n.d > snap.edge) break;
        const sx = seg[n.seg * 6] + n.t * (seg[n.seg * 6 + 3] - seg[n.seg * 6]);
        const sy = seg[n.seg * 6 + 1] + n.t * (seg[n.seg * 6 + 4] - seg[n.seg * 6 + 1]);
        const p = pointOf(n, sx, sy);
        if (visible(p, sx, sy)) {
          bestE = { d: n.d, id, p };
          break;
        }
      }

      // Narrow faces: the distance to the hit face's other edges tells how wide the face is here.
      const sideOk = (d: number, own: number[]) => {
        if (hitFace < 0) return true;
        const others = m.brep.faces[hitFace].edges.filter((id) => !own.includes(id) && !m.brep.edges[id].seam && near.has(id));
        if (!others.length) return true;
        const d2 = Math.min(...others.map((id) => near.get(id)!.d));
        return d <= d2 * 0.5;
      };
      if (best && sideOk(best.d, m.brep.vertices[best.id].edges)) {
        const p = m.brep.vertices[best.id].point;
        return { kind: 'vertex', id: best.id, point: [p[0], p[1], p[2]] };
      }
      if (bestE && sideOk(bestE.d, [bestE.id])) return { kind: 'edge', id: bestE.id, point: [bestE.p.x, bestE.p.y, bestE.p.z] };
    }

    if (!faceHit || faceHit.faceIndex == null || !allow.includes('face')) return null;
    const id = m ? hitFace : Math.floor(faceHit.faceIndex / 2);
    return { kind: 'face', id, point: [faceHit.point.x, faceHit.point.y, faceHit.point.z] };
  }

  /**
   * Highlight the picks (empty clears): the first orange, the second blue; a datum green.
   * Lives in its own group, apart from overlays.
   */
  setHighlight(picks: PickResult | PickResult[] | null, opts: { datum?: boolean } = {}): void {
    const list = picks === null ? [] : Array.isArray(picks) ? picks : [picks];
    this.clearGroup(this.highlight);
    list.forEach((p, i) => {
      const color = i === 0 && opts.datum ? HIGHLIGHT_DATUM : i === 0 ? HIGHLIGHT : HIGHLIGHT_B;
      this.addPick(this.highlight, p, color, 0.55, 6, 16, 'pick-highlight');
    });
    this.hoverKey = '';
    this.fillPickGroup(this.hover, null, HOVER, 0, 0, 0, 'hover-highlight');
  }

  private clearGroup(group: Group): void {
    group.traverse((o) => {
      const mat = (o as { material?: unknown }).material;
      // Shared materials (dimension lines) live as long as the viewer: freeing them would recompile shaders.
      if (mat instanceof LineMaterial && !mat.userData.shared) this.lineMaterials.delete(mat);
      disposeObject(o, false);
    });
    group.clear();
    this.requestRender();
  }

  private fillPickGroup(group: Group, pick: PickResult | null, color: number, faceOpacity: number, edgePx: number, vertexPx: number, name = 'pick-highlight'): void {
    this.clearGroup(group);
    this.addPick(group, pick, color, faceOpacity, edgePx, vertexPx, name);
  }

  private addPick(group: Group, pick: PickResult | null, color: number, faceOpacity: number, edgePx: number, vertexPx: number, name: string): void {
    const m = this.model;
    if (pick && pick.kind === 'face') {
      const mesh = this.facesOnly()[0];
      if (mesh) {
        const g = new BufferGeometry();
        g.setAttribute('position', mesh.geometry.getAttribute('position'));
        g.setIndex(mesh.geometry.getIndex());
        if (m) g.setDrawRange(m.faceFirstTri[pick.id] * 3, m.faceTriCount[pick.id] * 3);
        else g.setDrawRange(pick.id * 6, 6); // demo box: 2 triangles per face
        const hl = new Mesh(
          g,
          new MeshBasicMaterial({ color, transparent: true, opacity: faceOpacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
        );
        hl.name = name;
        hl.userData.sharedGeometry = true;
        group.add(hl);
      }
    }
    if (pick && pick.kind === 'edge' && m) {
      const pos: number[] = [];
      for (let i = 0; i < m.edgeOfSegment.length; i++) {
        if (m.edgeOfSegment[i] === pick.id) for (let k = 0; k < 6; k++) pos.push(m.edges[i * 6 + k]);
      }
      const line = this.fatLines(pos, new LineMaterial({ color, linewidth: edgePx, depthTest: false }), name);
      line.renderOrder = 20;
      group.add(line);
    }
    if (pick && (pick.kind === 'vertex' || pick.kind === 'point')) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pick.point, 3));
      const pts = new Points(g, new PointsMaterial({ color, size: vertexPx, sizeAttenuation: false, depthTest: false, map: dotTexture(), alphaTest: 0.5, transparent: true }));
      pts.name = name;
      pts.renderOrder = 21;
      group.add(pts);
    }
    this.requestRender();
  }

  /**
   * Draw a measurement's dimension lines, centre lines and markers, with labels as HTML over the
   * canvas (crisp at any zoom, and readable on phones). `fmt` formats a value in the session units.
   * Drawn on top of the model, so a dimension is never hidden behind the part.
   */
  setDimensions(dims: Dim[], fmt: (v: Value) => string): void {
    this.clearGroup(this.dims);
    this.labels.forEach((l) => l.el.remove());
    this.labels = [];
    const v3 = (a: ArrayLike<number>) => new Vector3(a[0], a[1], a[2]);
    const lines: number[] = [];
    const axes: number[] = [];
    const legs: number[][] = [[], [], []];
    const dots: number[] = [];
    const seg = (out: number[], a: Vector3, b: Vector3) => out.push(a.x, a.y, a.z, b.x, b.y, b.z);
    // Screen-facing helpers from the current camera: a dimension across a circle is drawn where it reads best.
    const right = new Vector3(1, 0, 0).applyQuaternion(this.active.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.active.quaternion);
    const across = (axis: Vector3) => {
      const u = right.clone().addScaledVector(axis, -right.dot(axis));
      if (u.lengthSq() < 1e-8) u.copy(up).addScaledVector(axis, -up.dot(axis));
      return u.normalize();
    };
    const arc = (out: number[], c: Vector3, u: Vector3, w: Vector3, r: number, from: number, to: number, n = 48) => {
      let prev: Vector3 | null = null;
      for (let i = 0; i <= n; i++) {
        const t = from + ((to - from) * i) / n;
        const p = c.clone().addScaledVector(u, r * Math.cos(t)).addScaledVector(w, r * Math.sin(t));
        if (prev) seg(out, prev, p);
        prev = p;
      }
    };
    const label = (text: string, at: Vector3, cls = '') => {
      const el = document.createElement('div');
      el.className = `dim-label ${cls}`.trim();
      el.textContent = text;
      el.dataset.testid = 'dim-label';
      this.labelLayer.appendChild(el);
      this.labels.push({ el, at });
    };

    for (const d of dims) {
      switch (d.t) {
        case 'linear': {
          const a = v3(d.a), b = v3(d.b);
          // An X, Y or Z leg is drawn in its axis colour, its label tinted to match.
          seg(d.axis !== undefined ? legs[d.axis] : lines, a, b);
          dots.push(a.x, a.y, a.z, b.x, b.y, b.z);
          label(fmt(d.label), a.clone().lerp(b, 0.5), d.axis !== undefined ? `leg ${'xyz'[d.axis]}` : '');
          break;
        }
        case 'diameter': {
          const c = v3(d.center), ax = v3(d.axis).normalize();
          const u = across(ax);
          const w = ax.clone().cross(u).normalize();
          arc(lines, c, u, w, d.radius, 0, Math.PI * 2, 72);
          const a = c.clone().addScaledVector(u, -d.radius), b = c.clone().addScaledVector(u, d.radius);
          seg(lines, a, b);
          dots.push(a.x, a.y, a.z, b.x, b.y, b.z);
          label(fmt(d.label), b.clone().addScaledVector(u, d.radius * 0.15), 'end');
          break;
        }
        case 'radius': {
          const c = v3(d.center), ax = v3(d.axis).normalize();
          let u = d.toward ? v3(d.toward).sub(c) : across(ax);
          u.addScaledVector(ax, -u.dot(ax));
          if (u.lengthSq() < 1e-12) u = across(ax);
          u.normalize();
          const w = ax.clone().cross(u).normalize();
          const rim = c.clone().addScaledVector(u, d.radius);
          seg(lines, c, rim);
          arc(lines, c, u, w, d.radius, -Math.PI / 5, Math.PI / 5, 24);
          dots.push(c.x, c.y, c.z, rim.x, rim.y, rim.z);
          label(fmt(d.label), rim.clone().addScaledVector(u, d.radius * 0.25 + this.radius * 0.02), 'end');
          break;
        }
        case 'angle': {
          const at = v3(d.at), u = v3(d.u).normalize();
          let w = v3(d.v).normalize();
          const total = u.angleTo(w);
          const n = u.clone().cross(w);
          // In-plane basis: u, and the direction towards w at right angles to u.
          w = n.lengthSq() > 1e-12 ? n.normalize().cross(u).normalize() : across(u);
          seg(lines, at, at.clone().addScaledVector(u, d.size * 1.25));
          seg(lines, at, at.clone().addScaledVector(u, d.size * 1.25 * Math.cos(total)).addScaledVector(w, d.size * 1.25 * Math.sin(total)));
          arc(lines, at, u, w, d.size, 0, total, 32);
          label(fmt(d.label), at.clone().addScaledVector(u, d.size * 1.45 * Math.cos(total / 2)).addScaledVector(w, d.size * 1.45 * Math.sin(total / 2)));
          break;
        }
        case 'point': {
          const p = v3(d.p);
          dots.push(p.x, p.y, p.z);
          if (d.label) label(fmt(d.label), p);
          break;
        }
        case 'axis':
          seg(axes, v3(d.a), v3(d.b));
          break;
        case 'box': {
          const lo = v3(d.min), hi = v3(d.max);
          const c = (x: number, y: number, z: number) => new Vector3(x ? hi.x : lo.x, y ? hi.y : lo.y, z ? hi.z : lo.z);
          for (const [a, b] of [
            [c(0, 0, 0), c(1, 0, 0)], [c(0, 1, 0), c(1, 1, 0)], [c(0, 0, 1), c(1, 0, 1)], [c(0, 1, 1), c(1, 1, 1)],
            [c(0, 0, 0), c(0, 1, 0)], [c(1, 0, 0), c(1, 1, 0)], [c(0, 0, 1), c(0, 1, 1)], [c(1, 0, 1), c(1, 1, 1)],
            [c(0, 0, 0), c(0, 0, 1)], [c(1, 0, 0), c(1, 0, 1)], [c(0, 1, 0), c(0, 1, 1)], [c(1, 1, 0), c(1, 1, 1)],
          ]) seg(axes, a, b);
          label(fmt(d.labels[0]), c(0, 0, 0).lerp(c(1, 0, 0), 0.5), 'x');
          label(fmt(d.labels[1]), c(1, 0, 0).lerp(c(1, 1, 0), 0.5), 'y');
          label(fmt(d.labels[2]), c(1, 0, 0).lerp(c(1, 0, 1), 0.5), 'z');
          break;
        }
      }
    }
    if (lines.length) {
      const l = this.fatLines(lines, dimMaterial(), 'dim-lines');
      l.renderOrder = 30;
      this.dims.add(l);
    }
    legs.forEach((leg, i) => {
      if (!leg.length) return;
      const l = this.fatLines(leg, legMaterial(i), `dim-leg-${'xyz'[i]}`);
      l.renderOrder = 30;
      this.dims.add(l);
    });
    if (axes.length) {
      const l = this.fatLines(axes, axisMaterial(), 'dim-axes');
      l.renderOrder = 29;
      this.dims.add(l);
    }
    this.labelLayer.hidden = this.labels.length === 0;
    if (dots.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(dots, 3));
      const pts = new Points(g, dimDotMaterial());
      pts.name = 'dim-dots';
      pts.renderOrder = 31;
      this.dims.add(pts);
    }
    this.requestRender();
  }

  /** Place the dimension labels over their 3D anchors (after each render). */
  private placeLabels(): void {
    if (!this.labels.length) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const v = new Vector3();
    for (const l of this.labels) {
      v.copy(l.at).project(this.active);
      const off = v.z < -1 || v.z > 1;
      l.el.style.display = off ? 'none' : '';
      l.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
    }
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
    this.lineMaterials.forEach((m) => m.resolution.set(w, h));
    this.updateOrthoFrustum();
    this.requestRender();
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    this.stepAnimation(performance.now());
    this.controls.update(); // advances damping; fires 'change' while moving
    if (this.dirty) {
      this.dirty = false;
      // Key light above-right of the viewer, aimed at the orbit target.
      const cam = this.active;
      this.key.position.copy(cam.position).add(new Vector3(0.4, 0.3, 1).applyQuaternion(cam.quaternion).multiplyScalar(this.radius));
      this.key.target.position.copy(this.controls.target);
      this.prepareLines();
      this.draw(cam);
      this.placeLabels();
      this.placeBalloons();
      if (!this.firstFrameDone) {
        this.firstFrameDone = true;
        this.container.dispatchEvent(new CustomEvent('viewer:firstframe', { bubbles: true }));
      }
    }
  };

  /** On a press that will orbit, remember the visible model point under the pointer, if any. */
  private pickPivot(e: PointerEvent): void {
    this.pivot = null;
    const c = this.controls;
    if (!c.enabled || !c.enableRotate || !e.isPrimary) return;
    if (e.pointerType !== 'touch' && (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey)) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.active.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.active);
    const hit = this.firstHit(Math.max(this.radius * 2e-3, 1e-4));
    if (hit) this.pivot = hit.point.clone();
  }

  /**
   * OrbitControls turned the camera around its target; move camera and target together so the turn
   * is around the pivot instead. A turn R about the target, then a shift of (P − T) − R(P − T), is the
   * same turn about P. Pan and zoom don't change the camera's orientation, so they pass through untouched.
   */
  private turnAroundPivot(q0: Quaternion, t0: Vector3): void {
    if (!this.pivot) return;
    const turn = this.active.quaternion.clone().multiply(q0.invert());
    if (Math.abs(turn.w) > 1 - 1e-12) return;
    const v = this.pivot.clone().sub(t0);
    const shift = v.clone().sub(v.clone().applyQuaternion(turn));
    this.active.position.add(shift);
    this.controls.target.add(shift);
    this.active.updateMatrixWorld();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    // Shared materials outlive a viewer while others (drawing views) still use them.
    Viewer.all.delete(this);
    const last = --Viewer.live === 0;
    this.scene.traverse((o) => disposeObject(o, last));
    this.labelLayer.remove();
    this.calloutLayer?.remove();
    this.loupeTarget?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    if (!last) return;
    sharedMaterials.clear();
    sharedEdgeMaterial = null;
    sharedVertexMaterial = null;
    sharedDot?.dispose();
    sharedDot = null;
    sharedDim = null;
    sharedAxis = null;
    sharedDimDot = null;
  }

  /** Viewers alive on the page (the 3D view, drawing views, thumbnail makers). */
  private static live = 0;
  private static all = new Set<Viewer>();
  private gridSpec: { half: number; step: number; z: number; x: number; y: number } | null = null;

  /** Theme colours for every 3D view (drawing views keep their paper look). Colours as '#rrggbb'. */
  /** The palette in use, as setPalette takes it (so a caller can restore it). */
  static currentPalette(): { bg: string; model: string; edge: string; wire: string; grid1: string; grid2: string } {
    const h = (n: number) => '#' + n.toString(16).padStart(6, '0');
    return { bg: h(pal.bg), model: h(pal.model), edge: h(pal.edge), wire: h(pal.wire), grid1: h(pal.grid1), grid2: h(pal.grid2) };
  }

  static setPalette(p: { bg: string; model: string; edge: string; wire: string; grid1: string; grid2: string }): void {
    const n = (h: string) => parseInt(h.slice(1), 16);
    Object.assign(pal, { bg: n(p.bg), model: n(p.model), edge: n(p.edge), wire: n(p.wire), grid1: n(p.grid1), grid2: n(p.grid2) });
    modelMaterial(MODEL_COLOR).color.setHex(n(p.model));
    for (const v of Viewer.all) v.applyPalette();
  }

  private applyPalette(): void {
    if (this.drawingMode) return;
    this.scene.background = new Color(pal.bg);
    this.renderer.setClearColor(pal.bg);
    // The grid: rebuilt in the new colours, same size and place.
    const g = this.gridSpec;
    const old = this.helpers.children.find((o) => o instanceof GridHelper);
    if (g && old) {
      const grid = new GridHelper(g.half * 2, Math.round((g.half * 2) / g.step), pal.grid1, pal.grid2);
      grid.rotation.x = Math.PI / 2;
      grid.position.set(g.x, g.y, g.z);
      this.helpers.remove(old);
      disposeObject(old);
      this.helpers.add(grid);
    }
    this.applyDisplay();
  }

  /**
   * Fat-line materials are shared between viewers, and each draws at its canvas size: set it just
   * before rendering.
   */
  private prepareLines(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.lineMaterials.forEach((m) => m.resolution.set(w, h));
  }

  /* ---------------------------------------------------------------------------------------------
   * Drawing style (M9d: drawings made from the model)
   * ------------------------------------------------------------------------------------------- */

  private drawingMode = false;

  /**
   * Show the model as a drawing view: white sheet, white faces, black B-rep edges, silhouette lines
   * (added by the caller as overlays), no grid or triad, and no orbiting (pan and zoom only).
   * Picking and measuring work exactly as in the 3D view.
   */
  setDrawingStyle(): void {
    this.drawingMode = true;
    this.scene.background = new Color(0xffffff);
    this.renderer.setClearColor(0xffffff);
    this.helpers.visible = false;
    this.controls.enableRotate = false;
    this.controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    this.controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
    this.renderer.domElement.setAttribute('aria-label', 'Drawing view. Drag to pan, wheel or pinch to zoom, tap to measure.');
    const white = new MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const ink = new LineMaterial({ color: 0x111111, linewidth: 1.6 });
    this.lineMaterials.add(ink);
    // Draw order: faces, then hidden lines (only where behind faces), then visible lines on top.
    for (const o of this.content.children) {
      if (isFaces(o)) {
        o.material = white;
        o.renderOrder = -2;
      } else if (o.name === 'step-edges') (o as LineSegments2).material = ink;
      else if (o.name === 'step-vertices') o.visible = false;
    }
    this.projCache = null;
    this.requestRender();
  }

  /** Visible half-height of the ortho view (model units): one scale for every view of a drawing. */
  get orthoHalf(): number {
    return this.orthoHalfHeight / this.ortho.zoom;
  }
  setOrthoHalf(h: number): void {
    this.orthoHalfHeight = h;
    this.ortho.zoom = 1;
    this.updateOrthoFrustum();
    this.controls.update();
    this.requestRender();
    this.cameraListeners.forEach((l) => l());
  }

  /** Render now and return the canvas (thumbnails: read it right away, before the next frame). */
  renderNow(): HTMLCanvasElement {
    this.prepareLines();
    this.active.updateMatrixWorld();
    this.draw(this.active);
    return this.renderer.domElement;
  }

  /** A fat-line overlay in this viewer's line set (silhouettes, hidden lines of drawing views). */
  lineOverlay(positions: ArrayLike<number>, mat: LineMaterial, name: string, renderOrder = 0): () => void {
    const l = this.fatLines(positions, mat, name);
    l.renderOrder = renderOrder;
    if (mat.dashed) l.computeLineDistances();
    const off = this.addOverlay(l);
    return () => {
      this.lineMaterials.delete(mat);
      off();
    };
  }

  /** The model's bounding radius and centre (drawing layouts). */
  get bounds(): { radius: number; center: [number, number, number] } {
    return { radius: this.radius, center: [this.center.x, this.center.y, this.center.z] };
  }
}

/**
 * Materials are shared and never disposed while the viewer lives: disposing the last material
 * that uses a shader program frees the program, and the next model would recompile it on the
 * main thread (60–120 ms), freezing the first frame. Keyed by color.
 */
const sharedMaterials = new Map<number, MeshStandardMaterial>();
let sharedEdgeMaterial: LineMaterial | null = null;
let sharedVertexMaterial: PointsMaterial | null = null;
let sharedDot: CanvasTexture | null = null;

/** A round dot for vertex points (PointsMaterial draws squares otherwise). */
function dotTexture(): CanvasTexture {
  if (!sharedDot) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
    sharedDot = new CanvasTexture(c);
  }
  return sharedDot;
}

function vertexMaterial(): PointsMaterial {
  if (!sharedVertexMaterial) {
    sharedVertexMaterial = new PointsMaterial({ color: pal.edge, size: VERTEX_PX, sizeAttenuation: false, map: dotTexture(), alphaTest: 0.5, transparent: true });
    sharedVertexMaterial.userData.shared = true;
  }
  return sharedVertexMaterial;
}

let sharedDim: LineMaterial | null = null;
let sharedAxis: LineMaterial | null = null;
let sharedDimDot: PointsMaterial | null = null;

/** X, Y, Z legs of a point-to-point dimension: red, green, blue (shared, like the dimension lines). */
const legMaterials: (LineMaterial | null)[] = [null, null, null];
function legMaterial(i: number): LineMaterial {
  let m = legMaterials[i];
  if (!m) {
    m = new LineMaterial({ color: [0xff4d4d, 0x3fd26b, 0x4d8dff][i], linewidth: 2.5, depthTest: false });
    m.userData.shared = true;
    legMaterials[i] = m;
  }
  return m;
}

function dimMaterial(): LineMaterial {
  if (!sharedDim) {
    sharedDim = new LineMaterial({ color: DIM_COLOR, linewidth: 2, depthTest: false, transparent: true });
    sharedDim.userData.shared = true;
  }
  return sharedDim;
}

function axisMaterial(): LineMaterial {
  if (!sharedAxis) {
    sharedAxis = new LineMaterial({ color: AXIS_COLOR, linewidth: 1.5, depthTest: false, transparent: true, opacity: 0.85 });
    sharedAxis.userData.shared = true;
  }
  return sharedAxis;
}

function dimDotMaterial(): PointsMaterial {
  if (!sharedDimDot) {
    sharedDimDot = new PointsMaterial({ color: DIM_COLOR, size: 8, sizeAttenuation: false, depthTest: false, map: dotTexture(), alphaTest: 0.5, transparent: true });
    sharedDimDot.userData.shared = true;
  }
  return sharedDimDot;
}

const stencilMaterials: (MeshBasicMaterial | null)[] = [null, null];
/** Counts the model's back faces up and front faces down in the stencil, drawing nothing. */
function stencilMaterial(back: boolean): MeshBasicMaterial {
  const i = back ? 0 : 1;
  let m = stencilMaterials[i];
  if (!m) {
    m = new MeshBasicMaterial({
      side: back ? BackSide : FrontSide,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      stencilWrite: true,
      stencilFunc: AlwaysStencilFunc,
    });
    const op = back ? IncrementWrapStencilOp : DecrementWrapStencilOp;
    m.stencilFail = m.stencilZFail = m.stencilZPass = op;
    m.userData.shared = true;
    stencilMaterials[i] = m;
  }
  return m;
}

let sharedCap: MeshBasicMaterial | null = null;
/** The filled cut face: drawn only where the stencil says the plane is inside the solid. */
function capMaterial(): MeshBasicMaterial {
  if (!sharedCap) {
    sharedCap = new MeshBasicMaterial({
      color: CAP_COLOR,
      side: DoubleSide,
      map: hatchTexture(),
      stencilWrite: true,
      stencilRef: 0,
      stencilFunc: NotEqualStencilFunc,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    sharedCap.stencilFail = sharedCap.stencilZFail = sharedCap.stencilZPass = ReplaceStencilOp;
    sharedCap.userData.shared = true;
  }
  return sharedCap;
}

/** Light diagonal hatching, like a section on a print. */
function hatchTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#b7b7b7';
  g.lineWidth = 6;
  for (let k = -64; k <= 128; k += 32) {
    g.beginPath();
    g.moveTo(k, 64);
    g.lineTo(k + 64, 0);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = 1000; // RepeatWrapping
  t.repeat.set(40, 40);
  return t;
}

function isFaces(o: Object3D): o is Mesh {
  return o.userData.faces === true;
}

function modelMaterial(color: number): MeshStandardMaterial {
  let m = sharedMaterials.get(color);
  if (!m) {
    m = newModelMaterial(color === MODEL_COLOR ? pal.model : color);
    m.userData.shared = true;
    sharedMaterials.set(color, m);
  }
  return m;
}

function edgeMaterial(): LineMaterial {
  if (!sharedEdgeMaterial) {
    sharedEdgeMaterial = new LineMaterial({ color: pal.edge, linewidth: EDGE_PX });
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
  // A highlight's geometry shares the model's buffers: dropping the wrapper must not free them.
  if (!o.userData.sharedGeometry) anyO.geometry?.dispose();
  const m = anyO.material;
  const drop = (x: Mat) => (includeShared || !x.userData.shared) && x.dispose();
  if (Array.isArray(m)) m.forEach(drop);
  else if (m) drop(m);
}
