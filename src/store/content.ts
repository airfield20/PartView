/**
 * File bytes for the open document, keyed by manifest file id.
 * Kept beside the store rather than in it, so store state stays plain serializable data.
 * Memory only: nothing here is ever written to browser storage.
 */
const content = new Map<string, Blob>();

/** Displayable content from importers (e.g. StepModel), keyed by manifest file id. */
const models = new Map<string, unknown>();

export const modelContent = {
  set(id: string, model: unknown): void {
    models.set(id, model);
  },
  get<T = unknown>(id: string): T | undefined {
    return models.get(id) as T | undefined;
  },
  has(id: string): boolean {
    return models.has(id);
  },
  delete(id: string): void {
    models.delete(id);
  },
};

export const fileContent = {
  set(id: string, blob: Blob): void {
    content.set(id, blob);
  },
  get(id: string): Blob | undefined {
    return content.get(id);
  },
  delete(id: string): void {
    content.delete(id);
  },
  clear(): void {
    content.clear();
  },
};
