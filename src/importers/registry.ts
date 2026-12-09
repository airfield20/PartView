/**
 * Importers turn file bytes into displayable content, each in a Web Worker
 * (plan: importers module). M1 registers one catch-all stub; M2 adds STEP,
 * M9 adds PDF, DXF and images. Adding an importer never changes this interface.
 */
import type { Progress } from '../workers/protocol';

export interface ImportContext {
  onProgress(p: Progress): void;
  signal: AbortSignal;
}

export interface ImportResult {
  /** Short summary shown in the files panel and kept in store (plain data). */
  info: Record<string, string | number>;
  /** Displayable content (e.g. a StepModel). Kept beside the store, in memory only. */
  model?: unknown;
  /** Display units the file asks for (STEP units), applied when this file is the one shown. */
  displayUnits?: 'mm' | 'in';
}

export interface Importer {
  /** Manifest file type this importer produces, e.g. "step". */
  type: string;
  /** Higher wins when several importers can handle a file. */
  priority: number;
  /** Decide from the name and the first bytes (up to 512) of the file. Must be cheap. */
  canHandle(name: string, head: Uint8Array): boolean;
  /** Load the file. Heavy work happens in a worker; this only orchestrates. */
  load(file: Blob, name: string, ctx: ImportContext): Promise<ImportResult>;
}

export class ImporterRegistry {
  private importers: Importer[] = [];

  register(importer: Importer): void {
    if (this.importers.some((i) => i.type === importer.type)) {
      throw new Error(`Importer "${importer.type}" is already registered`);
    }
    this.importers.push(importer);
    this.importers.sort((a, b) => b.priority - a.priority);
  }

  find(name: string, head: Uint8Array): Importer | undefined {
    return this.importers.find((i) => i.canHandle(name, head));
  }

  list(): readonly Importer[] {
    return this.importers;
  }
}
