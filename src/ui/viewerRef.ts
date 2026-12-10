/** The app's one viewer, for UI parts that need the camera (saving a callout's view). */
import type { Viewer } from '../viewer/viewer';

export const viewerRef: { current: Viewer | null } = { current: null };

/** The viewer the current picks were made in: a drawing view (M9d), or null for the 3D view. */
export const pickSource: { current: Viewer | null } = { current: null };
