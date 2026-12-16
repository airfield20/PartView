/**
 * The open document and session state (plan: store module).
 *
 * `manifest` is the shareable slice: from M5 it is what gets encoded into a package.
 * Everything else is session-only and never leaves the browser tab.
 * All state is plain, serializable data; file bytes live in ./content.ts.
 */
import { calloutOnFile, isOn3d, renumber, type Callout } from '../callouts/model';
import type { Brand } from '../ui/brand';
import type { ThemeSpec } from '../ui/theme';
import type { Progress } from '../workers/protocol';

export type LengthUnit = 'mm' | 'in';

export interface Units {
  display: LengthUnit;
  decimals: number;
  /** Where coordinates are measured from (model mm): the zero point. None: the model's own origin. */
  origin?: [number, number, number];
}

/** The author's zero point (user request), kept in the package: what coordinates are measured from. */
export interface ZeroPoint {
  p: [number, number, number];
  /** What it is, e.g. "Corner", "Hole centre", "Box corner (X min, Y min, Z min)". */
  label: string;
}

/** A file entry as it will appear in the package manifest (spec: Manifest sketch). */
export interface ManifestFile {
  id: string;
  name: string;
  /** Importer type that handled the file, e.g. "file" in M1, "step" from M2. */
  type: string;
  bytes: number;
  /** SHA-256 of the file's bytes, hex. Set when a package is made. */
  sha256?: string;
  /**
   * M13: a linked file, loaded from this exact link (relative to the Portable Parts page, or absolute)
   * instead of being packed in; the package then carries no bytes for it.
   */
  url?: string;
  /** M13: the linked file's fingerprint when it was added (size and checksum), to spot changes. */
  fp?: string;
}

/** A saved camera view (spec: Manifest "views"). Lengths in mm. */
export interface SavedView {
  name: string;
  /** Camera position; for an orthographic view, where a perspective camera would show the same size. */
  cam: [number, number, number];
  target: [number, number, number];
  ortho: boolean;
}

export interface Manifest {
  v: 1;
  title: string;
  units: Units;
  files: ManifestFile[];
  /** Named views the author saved (V-7). (M5 packages put their opening view here as "Saved view".) */
  views?: SavedView[];
  /** The view the package opens on (M8; earlier packages used views[0]). */
  start?: SavedView;
  /** Callouts and free notes (M8). */
  callouts?: Callout[];
  /** The author's general notes for the machinist (M8). */
  notepad?: string;
  /** The zero point (user request); none: the part's box corner at X, Y and Z min. */
  origin?: ZeroPoint;
  /** The author's icon, page title and theme (user request); shown in every copy of the part. */
  brand?: Brand;
  /** What the machinist sees first: the 3D model, or a print (its manifest file id) (M9). */
  defaultView?: string;
  /** With a print as defaultView: it opens beside the 3D model, side by side (user request, 2026-12-13). */
  defaultSplit?: boolean;
  /** Opens in model only: just the model, its zero and the view cube (user request, 2026-12-14). */
  showcase?: boolean;
  /** Reserved for M10 (replies). */
  replies?: unknown[];
  /** A copy downloaded from Portable Parts Cloud: the part's link and the stored version's SHA-256, so the
   *  copy can tell when the Cloud has a newer version (owner, 2026-12-15). */
  cloud?: { url: string; sha: string };
}

/**
 * Settings for this device only (M11), never shared in the package: a theme that overrides the
 * part's, keeping the screen on in Machinist View, and bigger buttons for gloved hands.
 */
export interface DeviceSettings {
  theme: ThemeSpec | null;
  wake: boolean;
  gloves: boolean;
  /** The S Pen button deselects even with the pen away from the screen (via Air actions' media controls). */
  penRemote: boolean;
}

/** The work area: which tab shows, and model and print side by side (or stacked) (M9). */
export interface Workspace {
  /** 'model', or a print's file id. */
  tab: string;
  split: boolean;
  /** Page shown for each print (1-based; absent = 1). */
  pages: Record<string, number>;
  /** A point to bring into view on a print (from a callout card); seq changes each time. */
  focus: { file: string; page: number; xy: [number, number]; seq: number } | null;
  /** Placing a callout's pin: the next tap on a print sets it. */
  pinning: string | null;
}

/** What the screen shows of the callouts (session only, not packaged). */
export interface CalloutUi {
  selected: string | null;
  visible: boolean;
  /** Author's left panel. */
  panel: boolean;
  /** Callout being edited in the editor dialog. */
  editing: string | null;
  /** Machinist's notepad box. */
  notepad: boolean;
}

export type LoadStatus = 'loading' | 'ready' | 'error' | 'cancelled';

export interface LoadedFile {
  status: LoadStatus;
  /** Importer-specific summary of the loaded content. */
  info?: Record<string, string | number>;
  error?: string;
}

export interface Task {
  id: string;
  /** What is being worked on, e.g. the file name. */
  label: string;
  progress: Progress | null;
  startedAt: number;
  cancellable: boolean;
}

export interface Notice {
  id: string;
  level: 'info' | 'error';
  text: string;
  /** Close by itself after this many ms (for messages also shown elsewhere, e.g. in the file list). */
  ttlMs?: number;
  /** A link shown after the text. */
  link?: { href: string; label: string };
  /** A Try again button: the web viewer waiting for a download from portable.parts (src/web/pieces.ts). */
  retry?: boolean;
}

export interface PickResult {
  /** 'point': a kept construction point (e.g. a radius's sharp corner); id indexes `kept`. */
  kind: 'face' | 'edge' | 'vertex' | 'point';
  id: number;
  point: [number, number, number];
}

/**
 * A section plane (session only, user request). `n` is the plane's direction (unit), `d` its
 * position along it (n·p = d). The part beyond it (n·p > d) is hidden, or the part before with
 * `flip`. `ref` is where the readout's 0 is along n: the zero for X/Y/Z, the picked face or axis.
 */
export interface Section {
  mode: 'x' | 'y' | 'z' | 'face' | 'axis';
  n: [number, number, number];
  d: number;
  ref: number;
  flip: boolean;
}

/** A point kept on the model to measure against (user request: a radius's sharp corner). */
export interface KeptPoint {
  id: number;
  p: [number, number, number];
  label: string;
}

/** How the model is drawn (session only). */
export interface ViewSettings {
  projection: 'perspective' | 'ortho';
  /** Edge lines and corner dots, or smooth shading with no lines. */
  edges: 'lines' | 'smooth';
  /** STEP colours, or uniform grey. */
  colour: 'colour' | 'none';
  /** Shaded faces, or edges only. */
  style: 'solid' | 'wireframe';
}

/** The active tool and its picks so far (session only). */
export interface MeasureState {
  /** Tool id from the tools registry ('smart' when none is chosen). */
  tool: string;
  picks: PickResult[];
  /** What to pick instead, after a pick the tool can't use. */
  hint: string | null;
}

export interface State {
  manifest: Manifest;
  loaded: Record<string, LoadedFile>;
  measure: MeasureState;
  view: ViewSettings;
  /** The session's display units. Starts from manifest.units; switching never changes the package. */
  sessionUnits: Units;
  /** The user picked the units or decimals: opening another file no longer resets them to its units. */
  unitsChosen: boolean;
  mode: 'author' | 'view';
  /** How the current part was opened, so Cloud branding defaults only apply to loose imports. */
  partSource: 'files' | 'package';
  /** A saved view to show once the package's model is on screen (then cleared). */
  openView: SavedView | null;
  calloutUi: CalloutUi;
  workspace: Workspace;
  device: DeviceSettings;
  /** Points kept on the model for measuring against (session only). */
  kept: KeptPoint[];
  /** The section plane, if one is on; `picking` while the next tap on the model chooses its face. */
  section: Section | null;
  /** Bumped when the open model's geometry changes in place (its zero moved): the 3D view shows it again. */
  modelRev: number;
  sectionPicking: boolean;
  /** Model only (user request): just the model, the zero marker and the view cube; nothing else shows or picks. */
  showcase: boolean;
  /** M13: linked files whose content no longer matches their fingerprint: file id → new fingerprint. */
  changed: Record<string, string>;
  /** A view to turn to smoothly (a callout card, a saved view, Show/Hide all); the viewer clears it. */
  flyTo: { view: SavedView | 'iso'; seq: number } | null;
  tasks: Task[];
  notices: Notice[];
}

export const initialState = (): State => ({
  manifest: { v: 1, title: 'Untitled', units: { display: 'mm', decimals: 3 }, files: [] },
  loaded: {},
  measure: { tool: 'smart', picks: [], hint: null },
  view: { projection: 'ortho', edges: 'lines', colour: 'colour', style: 'solid' },
  sessionUnits: { display: 'mm', decimals: 3 },
  unitsChosen: false,
  mode: 'author',
  partSource: 'files',
  openView: null,
  calloutUi: { selected: null, visible: true, panel: false, editing: null, notepad: true },
  workspace: { tab: 'model', split: false, pages: {}, focus: null, pinning: null },
  device: { theme: null, wake: true, gloves: false, penRemote: false },
  kept: [],
  section: null,
  modelRev: 0,
  sectionPicking: false,
  showcase: false,
  changed: {},
  flyTo: null,
  tasks: [],
  notices: [],
});

export type Action =
  | { type: 'file/added'; file: ManifestFile }
  | { type: 'file/loaded'; id: string; info: Record<string, string | number> }
  | { type: 'file/failed'; id: string; error: string }
  | { type: 'file/cancelled'; id: string }
  | { type: 'file/removed'; id: string }
  | { type: 'task/started'; task: Task }
  | { type: 'task/progress'; id: string; progress: Progress }
  | { type: 'task/ended'; id: string }
  | { type: 'notice/shown'; notice: Notice }
  | { type: 'notice/dismissed'; id: string }
  | { type: 'measure/tool'; tool: string }
  | { type: 'measure/picks'; picks: PickResult[]; hint?: string | null }
  | { type: 'units/session'; units: Partial<Units>; byUser?: boolean }
  | { type: 'title/set'; title: string }
  | { type: 'mode/set'; mode: 'author' | 'view' }
  | { type: 'part/source'; source: State['partSource'] }
  | { type: 'view/open'; view: SavedView | null }
  | { type: 'manifest/extras'; views: SavedView[]; start?: SavedView; callouts: Callout[]; notepad?: string; replies: unknown[] }
  | { type: 'callout/add'; callout: Callout }
  | { type: 'callout/update'; id: string; patch: Partial<Omit<Callout, 'id' | 'n'>> }
  | { type: 'callout/remove'; id: string }
  | { type: 'callout/move'; id: string; to: number }
  | { type: 'callout/ui'; ui: Partial<CalloutUi> }
  | { type: 'notepad/set'; text: string }
  | { type: 'views/add'; view: SavedView }
  | { type: 'views/rename'; index: number; name: string }
  | { type: 'views/remove'; index: number }
  | { type: 'brand/set'; brand: Brand | undefined }
  | { type: 'device/set'; device: Partial<DeviceSettings> }
  | { type: 'origin/set'; origin: ZeroPoint | undefined }
  | { type: 'kept/add'; p: [number, number, number]; label: string }
  | { type: 'kept/clear' }
  | { type: 'section/set'; section: Section | null }
  /** The STEP file's zero moved (src/zero/moveZero.ts): its geometry shifted by -`by` (mm); everything kept in model coordinates follows. */
  | { type: 'zero/moved'; id: string; by: [number, number, number]; bytes: number; origin: ZeroPoint | undefined; view: SavedView | null }
  | { type: 'file/changed'; id: string; fp: string }
  | { type: 'file/useNew'; id: string }
  | { type: 'section/picking'; on: boolean }
  | { type: 'showcase/set'; on: boolean }
  | { type: 'manifest/showcase'; on: boolean }
  | { type: 'origin/session'; origin: [number, number, number] | undefined }
  | { type: 'workspace/tab'; tab: string }
  | { type: 'workspace/split'; split: boolean }
  | { type: 'workspace/page'; file: string; page: number }
  | { type: 'workspace/focus'; file: string; page: number; xy: [number, number] }
  | { type: 'workspace/pinning'; id: string | null }
  | { type: 'manifest/defaultView'; view: string | undefined; split?: boolean }
  | { type: 'fly/to'; view: SavedView | 'iso' }
  | { type: 'fly/done' }
  | { type: 'view/projection'; projection: 'perspective' | 'ortho' }
  | { type: 'view/display'; display: Partial<Omit<ViewSettings, 'projection'>> };

/** Does closing this file take the 3D model away? */
function modelGoneFor(state: State, id: string): boolean {
  const f = state.manifest.files.find((x) => x.id === id);
  return !!f && !['pdf', 'image', 'dxf', 'drawing'].includes(f.type);
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'file/added': {
      const files = [...state.manifest.files, action.file];
      // The first file names the document, like the spec's link title default.
      const title = state.manifest.files.length === 0 ? stripExtension(action.file.name) : state.manifest.title;
      return {
        ...state,
        manifest: { ...state.manifest, title, files },
        loaded: { ...state.loaded, [action.file.id]: { status: 'loading' } },
      };
    }
    case 'file/loaded':
      return withLoaded(state, action.id, { status: 'ready', info: action.info });
    case 'file/failed':
      return withLoaded(state, action.id, { status: 'error', error: action.error });
    case 'file/cancelled':
      return withLoaded(state, action.id, { status: 'cancelled' });
    case 'file/removed': {
      if (action.id in state.changed) {
        const { [action.id]: _gone, ...changed } = state.changed;
        state = { ...state, changed };
      }
      // Callouts, notes and views belong to the part: closing it clears them.
      if (state.manifest.files.length === 1 && state.manifest.files[0].id === action.id) {
        state = {
          ...state,
          manifest: { ...state.manifest, callouts: [], notepad: '', views: [], start: undefined },
          calloutUi: { ...state.calloutUi, selected: null, editing: null },
        };
      }
      const files = state.manifest.files.filter((f) => f.id !== action.id);
      const { [action.id]: _removed, ...loaded } = state.loaded;
      const title = files.length === 0 ? 'Untitled' : state.manifest.title;
      const workspace = state.workspace.tab === action.id ? { ...state.workspace, tab: 'model' } : state.workspace;
      const defaultView = state.manifest.defaultView === action.id ? undefined : state.manifest.defaultView;
      const defaultSplit = defaultView && defaultView !== 'model' && !modelGoneFor(state, action.id) ? state.manifest.defaultSplit : undefined;
      // Pins on a closed print go with it; a callout that lived only on that print goes too.
      let callouts = state.manifest.callouts;
      if (callouts?.some((c) => c.pin?.file === action.id)) {
        callouts = renumber(callouts.filter((c) => !(c.pin?.file === action.id && c.on3d === false)).map((c) => (c.pin?.file === action.id ? { ...c, pin: undefined } : c)));
      }
      // The zero point belongs to the model: closing the model clears it.
      const gone = state.manifest.files.find((f) => f.id === action.id);
      const modelGone = !!gone && !['pdf', 'image', 'dxf', 'drawing'].includes(gone.type);
      const origin = modelGone ? undefined : state.manifest.origin;
      const kept = modelGone ? [] : state.kept;
      const section = modelGone ? null : state.section;
      // Model only belongs to the model too.
      const showcase = modelGone ? undefined : state.manifest.showcase;
      return {
        ...state,
        manifest: { ...state.manifest, title, files, defaultView, defaultSplit, callouts, origin, showcase },
        loaded,
        workspace,
        kept,
        section,
        sectionPicking: modelGone ? false : state.sectionPicking,
        showcase: modelGone ? false : state.showcase,
      };
    }
    case 'task/started':
      return { ...state, tasks: [...state.tasks.filter((t) => t.id !== action.task.id), action.task] };
    case 'task/progress':
      return {
        ...state,
        tasks: state.tasks.map((t) => (t.id === action.id ? { ...t, progress: action.progress } : t)),
      };
    case 'task/ended':
      return { ...state, tasks: state.tasks.filter((t) => t.id !== action.id) };
    case 'notice/shown':
      return { ...state, notices: [...state.notices.filter((n) => n.id !== action.notice.id), action.notice] };
    case 'notice/dismissed':
      return { ...state, notices: state.notices.filter((n) => n.id !== action.id) };
    case 'measure/tool':
      // A new tool starts with no picks (also when the same tool is chosen again: a fresh start).
      return { ...state, measure: { tool: action.tool, picks: [], hint: null } };
    case 'measure/picks':
      return { ...state, measure: { ...state.measure, picks: action.picks, hint: action.hint ?? null } };
    case 'units/session': {
      if (!action.byUser && state.unitsChosen) return state;
      const decimals = clampDecimals(action.units.decimals ?? state.sessionUnits.decimals);
      return {
        ...state,
        sessionUnits: { ...state.sessionUnits, display: action.units.display ?? state.sessionUnits.display, decimals },
        unitsChosen: state.unitsChosen || !!action.byUser,
      };
    }
    case 'view/projection':
      if (state.view.projection === action.projection) return state;
      return { ...state, view: { ...state.view, projection: action.projection } };
    case 'view/display': {
      const next = { ...state.view, ...action.display };
      const same = (Object.keys(next) as (keyof ViewSettings)[]).every((k) => next[k] === state.view[k]);
      return same ? state : { ...state, view: next };
    }
    case 'mode/set':
      return state.mode === action.mode ? state : { ...state, mode: action.mode };
    case 'part/source':
      return state.partSource === action.source ? state : { ...state, partSource: action.source };
    case 'view/open':
      return { ...state, openView: action.view };
    case 'manifest/extras':
      return {
        ...state,
        manifest: { ...state.manifest, views: action.views, start: action.start, callouts: renumber(action.callouts), notepad: action.notepad ?? '', replies: action.replies },
        calloutUi: { ...state.calloutUi, selected: null, editing: null, visible: true, notepad: true },
      };
    case 'callout/add':
      return {
        ...state,
        manifest: { ...state.manifest, callouts: renumber([...(state.manifest.callouts ?? []), action.callout]) },
      };
    case 'callout/update': {
      const list = state.manifest.callouts ?? [];
      if (!list.some((c) => c.id === action.id)) return state;
      // Editing a callout (anything but dragging its balloon) counts as fixing it (M13).
      const fixes = !('outdated' in action.patch) && Object.keys(action.patch).some((k) => k !== 'balloon');
      return {
        ...state,
        manifest: { ...state.manifest, callouts: list.map((c) => (c.id === action.id ? { ...c, ...action.patch, ...(fixes && c.outdated ? { outdated: false } : {}) } : c)) },
      };
    }
    case 'callout/remove': {
      const list = state.manifest.callouts ?? [];
      const ui = state.calloutUi;
      return {
        ...state,
        manifest: { ...state.manifest, callouts: renumber(list.filter((c) => c.id !== action.id)) },
        calloutUi: { ...ui, selected: ui.selected === action.id ? null : ui.selected, editing: ui.editing === action.id ? null : ui.editing },
      };
    }
    case 'callout/move': {
      const list = [...(state.manifest.callouts ?? [])];
      const from = list.findIndex((c) => c.id === action.id);
      if (from < 0) return state;
      const to = Math.max(0, Math.min(list.length - 1, action.to));
      const [c] = list.splice(from, 1);
      list.splice(to, 0, c);
      return { ...state, manifest: { ...state.manifest, callouts: renumber(list) } };
    }
    case 'callout/ui':
      return { ...state, calloutUi: { ...state.calloutUi, ...action.ui } };
    case 'notepad/set':
      return { ...state, manifest: { ...state.manifest, notepad: action.text.slice(0, NOTEPAD_MAX) } };
    case 'views/add':
      return { ...state, manifest: { ...state.manifest, views: [...(state.manifest.views ?? []), action.view] } };
    case 'views/rename':
      return {
        ...state,
        manifest: { ...state.manifest, views: (state.manifest.views ?? []).map((v, i) => (i === action.index ? { ...v, name: action.name.slice(0, 60) } : v)) },
      };
    case 'views/remove':
      return { ...state, manifest: { ...state.manifest, views: (state.manifest.views ?? []).filter((_, i) => i !== action.index) } };
    case 'kept/add': {
      if (state.kept.some((k) => Math.hypot(k.p[0] - action.p[0], k.p[1] - action.p[1], k.p[2] - action.p[2]) < 1e-9)) return state;
      const id = state.kept.reduce((m, k) => Math.max(m, k.id + 1), 0);
      return { ...state, kept: [...state.kept, { id, p: action.p, label: action.label }] };
    }
    case 'file/changed':
      return { ...state, changed: { ...state.changed, [action.id]: action.fp } };
    case 'file/useNew': {
      // Keep the callouts on the new file, each marked Outdated until it's fixed or marked correct.
      const fp = state.changed[action.id];
      const f = state.manifest.files.find((x) => x.id === action.id);
      if (fp === undefined || !f) return state;
      const { [action.id]: _, ...changed } = state.changed;
      const isModel = !['pdf', 'image', 'dxf', 'drawing'].includes(f.type);
      const callouts = (state.manifest.callouts ?? []).map((c) => (calloutOnFile(c, action.id, isModel) ? { ...c, outdated: true } : c));
      const files = state.manifest.files.map((x) => (x.id === action.id ? { ...x, fp, bytes: x.bytes } : x));
      return { ...state, changed, manifest: { ...state.manifest, files, callouts } };
    }
    case 'zero/moved': {
      const [bx, by, bz] = action.by;
      const v3 = (p: [number, number, number]): [number, number, number] => [p[0] - bx, p[1] - by, p[2] - bz];
      const view = <T extends { cam: [number, number, number]; target: [number, number, number] }>(v: T): T => ({ ...v, cam: v3(v.cam), target: v3(v.target) });
      const m = state.manifest;
      const callouts = m.callouts?.map((c) =>
        isOn3d(c) ? { ...c, anchor: v3(c.anchor), view: view(c.view), refs: c.refs.map((r) => ({ ...r, point: v3(r.point) })) } : c,
      );
      const files = m.files.map((f) => (f.id === action.id ? { ...f, bytes: action.bytes, sha256: undefined } : f));
      const section = state.section ? { ...state.section, d: state.section.d - (state.section.n[0] * bx + state.section.n[1] * by + state.section.n[2] * bz) } : null;
      return {
        ...state,
        manifest: {
          ...m,
          files,
          origin: action.origin,
          ...(m.views ? { views: m.views.map(view) } : {}),
          ...(m.start ? { start: view(m.start) } : {}),
          ...(callouts ? { callouts } : {}),
        },
        sessionUnits: state.sessionUnits.origin ? { ...state.sessionUnits, origin: v3(state.sessionUnits.origin) } : state.sessionUnits,
        kept: state.kept.map((k) => ({ ...k, p: v3(k.p) })),
        section,
        openView: action.view,
        modelRev: state.modelRev + 1,
      };
    }
    case 'section/set':
      return { ...state, section: action.section, sectionPicking: false };
    case 'manifest/showcase':
      return { ...state, manifest: { ...state.manifest, showcase: action.on ? true : undefined } };
    case 'showcase/set':
      return { ...state, showcase: action.on, sectionPicking: false };
    case 'section/picking':
      return { ...state, sectionPicking: action.on };
    case 'kept/clear':
      return state.kept.length ? { ...state, kept: [] } : state;
    case 'origin/set':
      return { ...state, manifest: { ...state.manifest, origin: action.origin } };
    case 'origin/session':
      return { ...state, sessionUnits: { ...state.sessionUnits, origin: action.origin } };
    case 'device/set':
      return { ...state, device: { ...state.device, ...action.device } };
    case 'brand/set':
      return { ...state, manifest: { ...state.manifest, brand: action.brand } };
    case 'workspace/tab':
      return state.workspace.tab === action.tab ? state : { ...state, workspace: { ...state.workspace, tab: action.tab } };
    case 'workspace/split':
      return state.workspace.split === action.split ? state : { ...state, workspace: { ...state.workspace, split: action.split } };
    case 'workspace/page':
      return { ...state, workspace: { ...state.workspace, pages: { ...state.workspace.pages, [action.file]: action.page } } };
    case 'workspace/focus':
      return {
        ...state,
        workspace: {
          ...state.workspace,
          pages: { ...state.workspace.pages, [action.file]: action.page },
          focus: { file: action.file, page: action.page, xy: action.xy, seq: (state.workspace.focus?.seq ?? 0) + 1 },
        },
      };
    case 'workspace/pinning':
      return { ...state, workspace: { ...state.workspace, pinning: action.id } };
    case 'manifest/defaultView':
      return { ...state, manifest: { ...state.manifest, defaultView: action.view, defaultSplit: action.split && action.view && action.view !== 'model' ? true : undefined } };
    case 'fly/to':
      return { ...state, flyTo: { view: action.view, seq: (state.flyTo?.seq ?? 0) + 1 } };
    case 'fly/done':
      return state.flyTo ? { ...state, flyTo: null } : state;
    case 'title/set':
      return { ...state, manifest: { ...state.manifest, title: action.title.trim() || 'Untitled' } };
    default: {
      const never: never = action;
      return never;
    }
  }
}

function withLoaded(state: State, id: string, loaded: LoadedFile): State {
  if (!state.loaded[id]) return state; // removed while loading
  return { ...state, loaded: { ...state.loaded, [id]: loaded } };
}

function clampDecimals(n: number): number {
  return Math.max(0, Math.min(6, Math.round(n)));
}

/**
 * A file counts as a STEP model by its extension, or by its header once the importer has read it.
 * A STEP file that failed or was cancelled doesn't count, so it never names the document.
 */
/** The latest pick (what the hover preview compares against). */
/** Print files (PDF, image, DXF), in the order they were added. */
export function printFiles(state: State): ManifestFile[] {
  return state.manifest.files.filter((f) => f.type === 'pdf' || f.type === 'image' || f.type === 'dxf' || f.type === 'drawing');
}

/** The tab really shown: a print tab whose file is gone falls back to the model. */
export function activeTab(state: State): string {
  const t = state.workspace.tab;
  const prints = printFiles(state);
  if (t !== 'model' && prints.some((f) => f.id === t)) return t;
  // Prints only (no model): show the first print rather than the demo box.
  if (prints.length > 0 && prints.length === state.manifest.files.length) return prints[0].id;
  return 'model';
}

/** A model (or other non-print file) is part of the open part. */
export function hasModelFile(state: State): boolean {
  return state.manifest.files.some((f) => f.type !== 'pdf' && f.type !== 'image' && f.type !== 'dxf' && f.type !== 'drawing');
}

/** The general notepad's length limit (characters). */
export const NOTEPAD_MAX = 4000;

export function lastPick(state: State): PickResult | null {
  return state.measure.picks[state.measure.picks.length - 1] ?? null;
}

export function isStepFile(state: State, f: ManifestFile): boolean {
  const status = state.loaded[f.id]?.status;
  if (status === 'error' || status === 'cancelled') return false;
  return /\.(step|stp)$/i.test(f.name) || f.type === 'step' || state.loaded[f.id]?.info?.detected === 'step';
}

/**
 * The model shown in the 3D view: the first STEP file that has loaded.
 * (v1 targets single parts; the M1 demo box shows while there is none.)
 */
export function shownModelId(state: State): string | null {
  const f = state.manifest.files.find((f) => f.type === 'step' && state.loaded[f.id]?.status === 'ready');
  return f ? f.id : null;
}

/**
 * Title shown in the top bar and the browser tab:
 * "3D Model Author View" or "3D Model Machinist View", then " - " and the first
 * 8 characters of the first STEP file's name (without extension) once one is open.
 */
export function displayTitle(state: State): string {
  const base = `3D Model ${state.mode === 'view' ? 'Machinist' : 'Author'} View`;
  const step = state.manifest.files.find((f) => isStepFile(state, f));
  return step ? `${base} - ${stripExtension(step.name).slice(0, 8)}` : base;
}

export function stripExtension(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(0, i) : name;
}

/**
 * The callouts to show (M13): none on a linked file that changed since the file was made (until
 * the author takes the new file). The same array while nothing relevant changes, for useStore.
 */
let shownMemo: { src: Callout[] | undefined; changed: Record<string, string>; files: ManifestFile[]; out: Callout[] } | null = null;
export function shownCallouts(state: State): Callout[] {
  const src = state.manifest.callouts;
  if (shownMemo && shownMemo.src === src && shownMemo.changed === state.changed && shownMemo.files === state.manifest.files) return shownMemo.out;
  const changed = state.manifest.files.filter((f) => f.id in state.changed);
  const all = src ?? [];
  const out = changed.length === 0 ? all : all.filter((c) => !changed.some((f) => calloutOnFile(c, f.id, !['pdf', 'image', 'dxf', 'drawing'].includes(f.type))));
  shownMemo = { src, changed: state.changed, files: state.manifest.files, out };
  return out;
}
