/** The app's importer registry, for UI parts that open files they made (drawings, M9d). */
import type { ImporterRegistry } from '../importers/registry';

export const importersRef: { current: ImporterRegistry | null } = { current: null };
