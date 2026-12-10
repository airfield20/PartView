/**
 * The open document and session state (plan: store module).
 *
 * `manifest` is the shareable slice: from M5 it is what gets encoded into a package.
 * Everything else is session-only and never leaves the browser tab.
 * All state is plain, serializable data; file bytes live in ./content.ts.
 */
import type { Progress } from '../workers/protocol';

export type LengthUnit = 'mm' | 'in';

export interface Units {
  display: LengthUnit;
  decimals: number;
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
  /** Referenced by URL instead of embedded (https only); the package then carries no bytes for it. */
  url?: string;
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
  /** Saved views; the first opens with the package. */
  views?: SavedView[];
  /** Reserved for M8 (callouts) and M10 (replies): always empty arrays in M5 packages. */
  callouts?: unknown[];
  replies?: unknown[];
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
}

export interface PickResult {
  kind: 'face' | 'edge' | 'vertex';
  id: number;
  point: [number, number, number];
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
  /** A saved view to show once the package's model is on screen (then cleared). */
  openView: SavedView | null;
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
  openView: null,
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
  | { type: 'view/open'; view: SavedView | null }
  | { type: 'manifest/extras'; views: SavedView[]; callouts: unknown[]; replies: unknown[] }
  | { type: 'view/projection'; projection: 'perspective' | 'ortho' }
  | { type: 'view/display'; display: Partial<Omit<ViewSettings, 'projection'>> };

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
      const files = state.manifest.files.filter((f) => f.id !== action.id);
      const { [action.id]: _removed, ...loaded } = state.loaded;
      const title = files.length === 0 ? 'Untitled' : state.manifest.title;
      return { ...state, manifest: { ...state.manifest, title, files }, loaded };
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
        sessionUnits: { display: action.units.display ?? state.sessionUnits.display, decimals },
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
    case 'view/open':
      return { ...state, openView: action.view };
    case 'manifest/extras':
      return { ...state, manifest: { ...state.manifest, views: action.views, callouts: action.callouts, replies: action.replies } };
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
