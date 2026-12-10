/** The app's one viewer, for UI parts that need the camera (saving a callout's view). */
import type { Viewer } from '../viewer/viewer';

export const viewerRef: { current: Viewer | null } = { current: null };
